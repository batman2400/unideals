import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

import { adminKey, corsHeaders, escapeHtml, isServiceCredential, json } from "../_shared/http.ts";
import {
  MAIL_FOOTER,
  REPLY_TO,
  TEAM_INBOX,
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
    const isServiceRole = isServiceCredential(
      req,
      SUPABASE_SERVICE_ROLE_KEY,
      SUPABASE_URL,
    );

    const payload = await req.json();
    const record = payload?.record;
    const inquiryId = String(record?.id ?? "").trim();
    const rawEmail = String(record?.email ?? "").trim();
    const rawMessage = String(record?.message ?? "");

    if (!inquiryId && (!rawEmail || !rawMessage.trim())) {
      return json({ success: false, error: "Missing inquiry details." }, 400);
    }

    let inquiryRow: {
      id: string;
      name: string;
      email: string;
      inquiry_type: string;
      brand_name: string | null;
      message: string;
    } | null = null;

    if (inquiryId) {
      const { data, error } = await admin
        .from("inquiries")
        .select("id, name, email, inquiry_type, brand_name, message")
        .eq("id", inquiryId)
        .maybeSingle();
      if (error) {
        console.error("Inquiry lookup by id failed:", error);
        return json({ success: false, error: "Could not verify inquiry." }, 500);
      }
      inquiryRow = data;
    } else {
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const { data, error } = await admin
        .from("inquiries")
        .select("id, name, email, inquiry_type, brand_name, message")
        .ilike("email", rawEmail)
        .eq("message", rawMessage)
        .gte("created_at", fiveMinutesAgo)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) {
        console.error("Inquiry lookup failed:", error);
        return json({ success: false, error: "Could not verify inquiry." }, 500);
      }
      inquiryRow = data;
    }

    if (!inquiryRow) {
      return json({ success: false, error: "Inquiry record not found." }, 404);
    }

    if (!isServiceRole) {
      const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const [{ count: emailCount }, { count: globalCount }] = await Promise.all([
        admin
          .from("inquiries")
          .select("id", { count: "exact", head: true })
          .ilike("email", inquiryRow.email)
          .gte("created_at", fifteenMinutesAgo),
        admin
          .from("inquiries")
          .select("id", { count: "exact", head: true })
          .gte("created_at", fifteenMinutesAgo),
      ]);

      if ((emailCount ?? 0) > 3 || (globalCount ?? 0) > 25) {
        return json({ success: false, error: "Too many inquiry notifications. Try again later." }, 429);
      }
    }

    // Atomic replay & duplicate-trigger guard when `inquiries.notified_at` exists.
    const { data: claimedRow, error: claimError } = await admin
      .from("inquiries")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", inquiryRow.id)
      .is("notified_at", null)
      .select("id")
      .maybeSingle();

    if (claimError && claimError.code !== "42703") {
      console.error("Inquiry notification claim failed:", claimError);
      return json({ success: false, error: "Could not claim inquiry notification." }, 500);
    }

    if (!claimError && !claimedRow) {
      return json({ success: true, skipped: true, reason: "already_notified" });
    }

    if (!RESEND_API_KEY) {
      console.error("RESEND_API_KEY is not configured.");
      return json({ success: false, error: "Email service unavailable." }, 500);
    }

    const name = String(inquiryRow.name || "there").trim();
    const email = String(inquiryRow.email || "").trim();
    const inquiryType = String(inquiryRow.inquiry_type || "general").trim();
    const brandName = String(inquiryRow.brand_name || "").trim();
    const messageHtml = escapeHtml(inquiryRow.message).replace(/\r?\n/g, "<br/>");

    // Send email to team
    const teamRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: TRANSACTIONAL_FROM,
        reply_to: REPLY_TO,
        to: [TEAM_INBOX],
        subject: `New Inquiry [${inquiryType}]: ${name}`,
        html: `<div style="font-family: sans-serif; max-width: 500px; padding: 20px; border: 1px solid #e5e7eb; border-radius: 8px;">
                 <h2 style="color: #0f172a; margin-top: 0;">New Inquiry Received</h2>
                 <p><strong>Name:</strong> ${escapeHtml(name)}</p>
                 <p><strong>Email:</strong> <a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></p>
                 <p><strong>Type:</strong> ${escapeHtml(inquiryType)}</p>
                 <p><strong>Brand:</strong> ${escapeHtml(brandName || "N/A")}</p>
                 <p><strong>Message:</strong></p>
                 <div style="background-color: #f8fafc; padding: 12px; border-radius: 6px; color: #334155;">${messageHtml}</div>
               </div>`,
      }),
    });

    if (!teamRes.ok) {
      const detail = await teamRes.text();
      console.error("Resend team notification rejected:", detail);
      return json({ success: false, error: "Could not send inquiry notification." }, 502);
    }

    // Send confirmation to user (non-blocking if team notification succeeded)
    const userRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: TRANSACTIONAL_FROM,
        reply_to: REPLY_TO,
        to: [email],
        subject: "We received your inquiry!",
        html: `<div style="font-family: sans-serif; max-width: 500px; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
                 <h2 style="color: #0f172a; margin-top: 0;">Hi ${escapeHtml(name)},</h2>
                 <p style="color: #475569; line-height: 1.5;">Thanks for reaching out to Uni Deals. We have received your inquiry and our support team will get back to you shortly.</p>
                 <br/>
                 <p style="color: #64748b; font-size: 14px; margin-bottom: 0;">Best regards,<br/><strong>The Uni Deals Team</strong></p>
                 ${MAIL_FOOTER}
               </div>`,
      }),
    });

    if (!userRes.ok) {
      const detail = await userRes.text();
      console.warn("Resend user confirmation failed:", detail);
    }

    return json({ success: true });
  } catch (error) {
    console.error("send-inquiry-notification failed:", error);
    return json({ success: false, error: "An unexpected error occurred." }, 500);
  }
});
