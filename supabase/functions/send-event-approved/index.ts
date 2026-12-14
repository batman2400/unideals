import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

import { adminKey, bearerToken, corsHeaders, escapeHtml, isServiceCredential, json } from "../_shared/http.ts";
import {
  MAIL_FOOTER,
  REPLY_TO,
  TRANSACTIONAL_FROM,
} from "../_shared/mail.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const admin = createClient(SUPABASE_URL, adminKey(SUPABASE_SERVICE_ROLE_KEY), {
  auth: { persistSession: false, autoRefreshToken: false },
});

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ success: false, error: "Method not allowed." }, 405);
  }

  try {
    const jwt = bearerToken(req.headers.get("Authorization"));
    const isServiceRole = isServiceCredential(
      req,
      SUPABASE_SERVICE_ROLE_KEY,
      SUPABASE_URL,
    );
    if (!isServiceRole) {
      if (!jwt) {
        return json({ success: false, error: "Not authenticated." }, 401);
      }
      const { data: callerData, error: callerError } = await admin.auth.getUser(jwt);
      if (callerError || !callerData?.user) {
        console.error("send-event-approved getUser:", callerError?.message);
        return json({ success: false, error: "Not authenticated." }, 401);
      }

      const { data: roleRow, error: roleError } = await admin
        .from("user_roles")
        .select("role")
        .eq("user_id", callerData.user.id)
        .maybeSingle();

      if (roleError) {
        console.error("Role check failed:", roleError);
        return json({ success: false, error: "Could not authorize this request." }, 500);
      }

      if (roleRow?.role !== "admin") {
        return json({ success: false, error: "Unauthorized. Admin access required." }, 403);
      }
    }

    const payload = await req.json();
    const record = payload?.record;
    const oldRecord = payload?.old_record;

    if (oldRecord?.status === "approved") {
      return json({ success: true, skipped: true, message: "Not an approval transition." });
    }

    const eventId = String(record?.id ?? payload?.event_id ?? "").trim();
    if (!eventId) {
      return json({ success: false, error: "Missing event id." }, 400);
    }

    const { data: eventRow, error: eventError } = await admin
      .from("events")
      .select("id, title, organizer_id, status")
      .eq("id", eventId)
      .maybeSingle();

    if (eventError) {
      console.error("Failed to load event:", eventError);
      return json({ success: false, error: "Could not load event." }, 500);
    }

    if (!eventRow) {
      return json({ success: false, error: "Event not found." }, 404);
    }

    if (eventRow.status !== "approved") {
      return json({ success: true, skipped: true, message: "Event is not approved." });
    }

    if (!eventRow.organizer_id) {
      return json({ success: false, error: "No organizer id." }, 400);
    }

    const { data: userData, error: userError } = await admin.auth.admin.getUserById(
      eventRow.organizer_id,
    );

    if (userError || !userData?.user?.email) {
      return json({ success: false, error: "Organizer email not found." }, 404);
    }

    if (!RESEND_API_KEY) {
      console.error("RESEND_API_KEY is not configured.");
      return json({ success: false, error: "Email service unavailable." }, 500);
    }

    // One email per approval. The website invoke and the events UPDATE webhook
    // both call this function; the first claim wins.
    const { data: claimedRow, error: claimError } = await admin
      .from("events")
      .update({ approval_notified_at: new Date().toISOString() })
      .eq("id", eventRow.id)
      .is("approval_notified_at", null)
      .select("id")
      .maybeSingle();

    if (claimError && claimError.code !== "42703") {
      console.error("Event approval claim failed:", claimError);
      return json({ success: false, error: "Could not claim approval notification." }, 500);
    }

    if (!claimError && !claimedRow) {
      return json({ success: true, skipped: true, reason: "already_notified" });
    }

    const userEmail = userData.user.email;
    const userName = String(userData.user.user_metadata?.full_name || "Student").trim();
    const eventTitle = String(eventRow.title || "Your event").trim();

    const emailRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: TRANSACTIONAL_FROM,
        reply_to: REPLY_TO,
        to: [userEmail],
        subject: `Your event "${eventTitle}" is approved!`,
        html: `<div style="font-family: sans-serif; max-width: 500px; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
                 <h2 style="color: #0f172a; margin-top: 0;">Hi ${escapeHtml(userName)},</h2>
                 <p style="color: #475569; line-height: 1.5;">Great news! Your event <strong>${escapeHtml(eventTitle)}</strong> has been approved and is now live on Uni Deals.</p>
                 <br/>
                 <p style="color: #64748b; font-size: 14px; margin-bottom: 0;">Best regards,<br/><strong>The Uni Deals Team</strong></p>
                 ${MAIL_FOOTER}
               </div>`,
      }),
    });

    if (!emailRes.ok) {
      const detail = await emailRes.text();
      console.error("Resend rejected send-event-approved:", detail);
      return json({ success: false, error: "Could not send notification email." }, 502);
    }

    return json({ success: true });
  } catch (error) {
    console.error("send-event-approved failed:", error);
    return json({ success: false, error: "An unexpected error occurred." }, 500);
  }
});
