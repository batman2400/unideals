import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useRoleContext } from "../lib/RoleContext";
import { supabase } from "../lib/supabaseClient";
import { uploadEventImage } from "../lib/eventImageUpload";
import { asHttpUrl } from "../lib/httpUrl";
import { LOCATION_ADDRESS_MAX, LOCATION_NAME_MAX, validateLocation } from "../lib/place";
import DateTimeFields, { combineLocalDateAndTime } from "../components/DateTimeFields";
import ImageCropModal from "../components/ImageCropModal";
import { EVENT_ASPECT_OPTIONS } from "../lib/imageCropUtils";

const EMPTY_FORM = {
  title: "",
  description: "",
  start_date: "",
  start_clock: "",
  end_date: "",
  end_clock: "",
  publish_date: "",
  publish_clock: "",
  location_name: "",
  location_address: "",
  is_online: false,
  category: "social",
  university_name: "",
  club_name: "",
  cover_image_url: "",
  target_audience: "all_students",
  external_registration_url: "",
};

function validateEventForm(formData) {
  const title = formData.title.trim();
  if (title.length < 3) return "Event title must be at least 3 characters.";

  const description = formData.description.trim();
  if (description.length < 20) {
    return "Add a description of at least 20 characters so students know what the event is.";
  }

  if (!formData.university_name.trim()) return "Add the university name.";
  if (!formData.is_online) {
    const locationError = validateLocation(
      { name: formData.location_name, address: formData.location_address },
      { required: true, requireAddress: false, subject: "Venue" },
    );
    if (locationError) return locationError;
  }

  const startIso = combineLocalDateAndTime(formData.start_date, formData.start_clock);
  if (!startIso) return "Please pick a start date and time.";
  const start = new Date(startIso);
  if (start.getTime() < Date.now() - 60 * 1000) {
    return "That start time has already passed. Pick a new start date and time in the future.";
  }

  const hasEnd = Boolean(formData.end_date || formData.end_clock);
  const endIso = hasEnd
    ? combineLocalDateAndTime(formData.end_date, formData.end_clock)
    : null;
  if (hasEnd && !endIso) {
    return "Please pick both an end date and an end time, or leave both blank.";
  }
  if (endIso && new Date(endIso).getTime() < start.getTime()) {
    return "End time must be on or after the start time.";
  }

  const hasPublish = Boolean(formData.publish_date || formData.publish_clock);
  const publishIso = hasPublish
    ? combineLocalDateAndTime(formData.publish_date, formData.publish_clock)
    : null;
  if (hasPublish && !publishIso) {
    return "Please pick both a publish date and time, or leave both blank.";
  }
  if (publishIso && new Date(publishIso).getTime() > start.getTime()) {
    return "The listing go-live time must be on or before the start time.";
  }

  const registrationUrl = formData.external_registration_url.trim();
  if (registrationUrl && !asHttpUrl(registrationUrl)) {
    return "Registration link must start with http:// or https://.";
  }

  return "";
}

const SUBMIT_TIMEOUT_MS = 20000;

class SubmitTimeoutError extends Error {
  constructor() {
    super("SUBMIT_TIMEOUT");
    this.name = "SubmitTimeoutError";
  }
}

// A stalled request would otherwise leave "Submitting..." up forever.
function withTimeout(promiseLike, ms = SUBMIT_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new SubmitTimeoutError()), ms);
  });
  return Promise.race([Promise.resolve(promiseLike), timeout]).finally(() =>
    clearTimeout(timer),
  );
}

function explainSubmitError(error) {
  if (error instanceof SubmitTimeoutError) {
    return "This is taking too long. Your details are still here. Check your connection and try again. If it keeps happening, wait a minute first: the event may already have been saved, and it stays hidden until an admin approves it.";
  }
  const message = error?.message || "";
  if (/row-level security/i.test(message) || error?.code === "42501") {
    return "Could not save this event (permission denied). Sign out, sign back in, and try again. If you added a cover image, try submitting once without it.";
  }
  if (/could not find the function/i.test(message)) {
    return "Event submission is not enabled on the server yet. Please try again after the latest database update.";
  }
  return message || "Failed to create event. Please try again.";
}

function CreateEvent() {
  const { user, loading: roleLoading, isAuthenticated } = useRoleContext();
  const navigate = useNavigate();

  const [formData, setFormData] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const [selectedImageFile, setSelectedImageFile] = useState(null);
  const [originalImageFile, setOriginalImageFile] = useState(null);
  const [selectedImagePreviewUrl, setSelectedImagePreviewUrl] = useState("");
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const isMountedRef = useRef(true);
  // A ref closes the double-click window that `disabled={submitting}`
  // leaves open, since setSubmitting only takes effect on re-render.
  const inFlightRef = useRef(false);
  const eventFileInputRef = useRef(null);
  const pageTitle = (
    <Helmet>
      <title>Create Event | Uni Deals</title>
    </Helmet>
  );

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedImageFile) {
      setSelectedImagePreviewUrl("");
      return;
    }

    const objectUrl = URL.createObjectURL(selectedImageFile);
    setSelectedImagePreviewUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedImageFile]);

  // Show a loading state briefly while checking auth
  if (roleLoading) {
    return (
      <>
        {pageTitle}
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
        </div>
      </>
    );
  }

  // Auth check: user must be logged in to submit an event
  if (!isAuthenticated) {
    return (
      <>
        {pageTitle}
        <div className="max-w-3xl mx-auto px-4 py-16 text-center animate-fade-in">
        <span className="material-symbols-outlined text-6xl text-primary mb-4">login</span>
        <h1 className="font-headline font-bold text-3xl text-on-background mb-2">Sign In Required</h1>
        <p className="text-on-surface-variant mb-6">
          You need to be signed in to submit an event. Sign in or create an account to get started.
        </p>
        <button
          onClick={() => window.dispatchEvent(new Event("open-auth-modal"))}
          className="px-6 py-2.5 bg-primary text-on-primary font-bold rounded-xl hover:bg-primary/90 transition-all active:scale-[0.98]"
        >
          Sign In
        </button>
        </div>
      </>
    );
  }

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (inFlightRef.current) return;

    setError("");
    setSuccess(false);

    const formError = validateEventForm(formData);
    if (formError) {
      setError(formError);
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);

    try {
      if (!user) throw new Error("You must be logged in to create an event.");

      const startIso = combineLocalDateAndTime(formData.start_date, formData.start_clock);
      const hasEnd = Boolean(formData.end_date || formData.end_clock);
      const endIso = hasEnd
        ? combineLocalDateAndTime(formData.end_date, formData.end_clock)
        : null;
      const hasPublish = Boolean(formData.publish_date || formData.publish_clock);
      const publishIso = hasPublish
        ? combineLocalDateAndTime(formData.publish_date, formData.publish_clock)
        : null;
      const registrationUrl = formData.external_registration_url.trim();
      const safeRegistrationUrl = registrationUrl ? asHttpUrl(registrationUrl) : null;

      // The page already holds the signed-in user. Calling auth.getUser()
      // here waits on the auth lock and can hang on repeat submits. The
      // server sets the real organizer from the session anyway.
      const organizerId = user.id;
      if (!organizerId) throw new Error("You must be logged in to create an event.");

      let finalImageUrl = formData.cover_image_url || null;

      if (selectedImageFile) {
        try {
          const { publicUrl } = await withTimeout(
            uploadEventImage({
              file: selectedImageFile,
              userId: organizerId,
            }),
          );
          finalImageUrl = publicUrl;
        } catch (uploadErr) {
          if (/row-level security/i.test(uploadErr?.message || "")) {
            throw new Error(
              "Cover image could not be uploaded. Try a JPEG or PNG under 5MB, or submit without an image.",
            );
          }
          throw uploadErr;
        }
      }

      const rpcArgs = {
        p_title: formData.title.trim(),
        p_description: formData.description.trim() || null,
        p_start_time: startIso,
        p_end_time: endIso,
        p_publish_at: publishIso,
        p_location_name: formData.is_online ? null : formData.location_name.trim() || null,
        p_location_address: formData.is_online ? null : formData.location_address.trim() || null,
        p_is_online: Boolean(formData.is_online),
        p_category: formData.category || "social",
        p_university_name: formData.university_name.trim() || null,
        p_club_name: formData.club_name.trim() || null,
        p_cover_image_url: finalImageUrl,
        p_target_audience: formData.target_audience || "all_students",
        p_external_registration_url: safeRegistrationUrl,
      };

      const { error: rpcError } = await withTimeout(
        supabase.rpc("submit_pending_event", rpcArgs),
      );

      if (rpcError && /could not find the function/i.test(rpcError.message || "")) {
        const { error: insertError } = await withTimeout(supabase.from("events").insert([
          {
            title: rpcArgs.p_title,
            description: rpcArgs.p_description,
            start_time: rpcArgs.p_start_time,
            end_time: rpcArgs.p_end_time,
            publish_at: rpcArgs.p_publish_at || new Date().toISOString(),
            location_name: rpcArgs.p_location_name,
            location_address: rpcArgs.p_location_address,
            is_online: rpcArgs.p_is_online,
            category: rpcArgs.p_category,
            university_name: rpcArgs.p_university_name,
            club_name: rpcArgs.p_club_name,
            cover_image_url: rpcArgs.p_cover_image_url,
            target_audience: rpcArgs.p_target_audience,
            external_registration_url: rpcArgs.p_external_registration_url,
            organizer_id: organizerId,
            status: "pending",
          },
        ]));
        if (insertError) throw insertError;
      } else if (rpcError) {
        throw rpcError;
      }

      setSuccess(true);
      setFormData(EMPTY_FORM);
      setSelectedImageFile(null);
      setOriginalImageFile(null);
      setSelectedImagePreviewUrl("");
      if (eventFileInputRef.current) eventFileInputRef.current.value = "";
      // Stay on the form so several events can be submitted in a row.
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      console.error("Error creating event:", err);
      setError(explainSubmitError(err));
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) setSubmitting(false);
    }
  };

  const previewStartIso = combineLocalDateAndTime(formData.start_date, formData.start_clock);

  return (
    <>
    {pageTitle}
    <div className="max-w-screen-2xl w-full mx-auto px-4 md:px-6 lg:px-8 py-6 md:py-8 animate-fade-in">
      <div className="mb-8">
        <button
          onClick={() => navigate("/events")}
          className="text-on-surface-variant/70 hover:text-on-background transition-colors cursor-pointer inline-flex items-center gap-1 mb-4 text-sm font-bold tracking-wider"
        >
          <span className="material-symbols-outlined text-[18px]">chevron_left</span>
          Back to Events
        </button>
        <h1 className="font-headline font-extrabold text-3xl tracking-tighter text-on-background">
          Create New Event
        </h1>
        <p className="text-on-surface-variant mt-2">
          Submit your event for review. It will appear on the public feed once approved by an admin.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        <div className="lg:col-span-7 xl:col-span-8">
          <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-outline-variant/20">
        {success && (
          <div className="mb-6 p-5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl flex items-start gap-3">
            <span className="material-symbols-outlined text-emerald-600 mt-0.5">check_circle</span>
            <div>
              <p className="font-bold text-sm mb-1">Event Submitted Successfully!</p>
              <p className="text-xs text-emerald-700 leading-relaxed">Your event is saved and pending review. It will not show on the public Events page until an admin approves it. You can submit another event below.</p>
              <button
                type="button"
                onClick={() => navigate("/events")}
                className="mt-3 text-xs font-bold text-emerald-800 underline underline-offset-2 hover:text-emerald-900"
              >
                Back to Events
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-6 p-4 bg-error/10 text-error rounded-2xl flex items-center gap-3">
            <span className="material-symbols-outlined">error</span>
            <p className="font-bold text-sm">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Event Title</label>
              <input
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                placeholder="e.g. Campus Tech Fest 2026"
                required
                className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Category</label>
              <select
                name="category"
                value={formData.category}
                onChange={handleChange}
                className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all appearance-none cursor-pointer"
              >
                <option value="social">Social & Networking</option>
                <option value="academic">Academic & Career</option>
                <option value="sports">Sports & Wellness</option>
                <option value="entertainment">Entertainment</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">University Name</label>
              <input
                type="text"
                name="university_name"
                value={formData.university_name}
                onChange={handleChange}
                placeholder="e.g. University of Example"
                required
                className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Hosting Club / Society (Optional)</label>
              <input
                type="text"
                name="club_name"
                value={formData.club_name}
                onChange={handleChange}
                placeholder="e.g. Computer Science Society"
                className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>
          </div>

          <div>
            <p className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">
              Event Start Date & Time
            </p>
            <DateTimeFields
              dateValue={formData.start_date}
              timeValue={formData.start_clock}
              onDateChange={(start_date) =>
                setFormData((prev) => ({
                  ...prev,
                  start_date,
                  start_clock: prev.start_clock || "09:00",
                }))
              }
              onTimeChange={(start_clock) => setFormData((prev) => ({ ...prev, start_clock }))}
              required
            />
          </div>

          <div>
            <p className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">
              Event End Date & Time (Optional)
            </p>
            <DateTimeFields
              dateValue={formData.end_date}
              timeValue={formData.end_clock}
              onDateChange={(end_date) =>
                setFormData((prev) => ({
                  ...prev,
                  end_date,
                  end_clock: prev.end_clock || "17:00",
                }))
              }
              onTimeChange={(end_clock) => setFormData((prev) => ({ ...prev, end_clock }))}
            />
          </div>

          <div>
            <p className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">
              Listing Go-Live / Publish At (Optional)
            </p>
            <DateTimeFields
              dateValue={formData.publish_date}
              timeValue={formData.publish_clock}
              onDateChange={(publish_date) =>
                setFormData((prev) => ({
                  ...prev,
                  publish_date,
                  publish_clock: prev.publish_clock || "09:00",
                }))
              }
              onTimeChange={(publish_clock) => setFormData((prev) => ({ ...prev, publish_clock }))}
            />
            <p className="text-[11px] text-on-surface-variant/70 mt-2 font-bold tracking-wide uppercase">
              Leave blank to publish when approved. A future date shows as Coming Soon until then.
            </p>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-outline-variant/30 bg-surface px-4 py-3">
            <span className="text-sm font-medium text-on-background">
              This is an online event (no physical venue)
            </span>
            <input
              type="checkbox"
              checked={formData.is_online}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, is_online: event.target.checked }))
              }
              className="h-5 w-5 rounded border-outline-variant/40 text-primary focus:ring-primary/30"
            />
          </label>

          {!formData.is_online ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Venue</label>
                <input
                  type="text"
                  name="location_name"
                  value={formData.location_name}
                  onChange={handleChange}
                  placeholder="e.g. Main Auditorium"
                  maxLength={LOCATION_NAME_MAX}
                  className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Address (optional)</label>
                <input
                  type="text"
                  name="location_address"
                  value={formData.location_address}
                  onChange={handleChange}
                  placeholder="e.g. University of Colombo, Reid Ave, Colombo 7"
                  maxLength={LOCATION_ADDRESS_MAX}
                  className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
                />
                <p className="text-[11px] text-on-surface-variant/70 mt-2 font-bold tracking-wide uppercase">
                  Attendees can open this in Maps, so include the campus or street.
                </p>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Target Audience</label>
              <select
                name="target_audience"
                value={formData.target_audience}
                onChange={handleChange}
                className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all appearance-none cursor-pointer"
              >
                <option value="all_students">All Students</option>
                <option value="university_only">University Only</option>
                <option value="high_school_only">High School Only</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">External Registration Link (Optional)</label>
              <input
                type="url"
                name="external_registration_url"
                value={formData.external_registration_url}
                onChange={handleChange}
                placeholder="https://example.com/register"
                className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 min-h-[48px] text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Upload Cover Image</label>
              <input
                type="file"
                ref={eventFileInputRef}
                accept="image/png, image/jpeg, image/webp"
                onChange={(e) => {
                  const file = e.target.files[0];
                  if (file) {
                    if (!file.type.startsWith("image/")) {
                      setError("Please select an image file (JPG, PNG, or WEBP).");
                      return;
                    }
                    setError("");
                    setOriginalImageFile(file);
                    setFormData((prev) => ({ ...prev, cover_image_url: "" }));
                    setIsCropModalOpen(true);
                  }
                }}
                className="hidden"
              />
              <div
                className="relative border-2 border-dashed border-outline-variant/30 rounded-xl p-4 bg-surface-container/30 hover:bg-surface-container/50 transition-colors flex items-center justify-center min-h-[100px] cursor-pointer"
                onClick={() => eventFileInputRef.current?.click()}
              >
                {!selectedImagePreviewUrl && !formData.cover_image_url ? (
                  <div className="flex flex-col items-center justify-center text-center">
                    <span className="material-symbols-outlined text-on-surface-variant/50 text-3xl mb-1">cloud_upload</span>
                    <p className="text-sm font-bold text-on-surface-variant">Click or drag image to upload</p>
                    <p className="text-[10px] text-on-surface-variant/70 uppercase tracking-wide mt-1">Large photos are resized automatically</p>
                  </div>
                ) : (
                  <div className="w-full flex flex-col items-center gap-3">
                    <div className="relative w-full max-w-xs aspect-video rounded-xl overflow-hidden border border-outline-variant/30 bg-surface shadow-md group">
                      <img src={selectedImagePreviewUrl || formData.cover_image_url} alt="Preview" className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/45 flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setIsCropModalOpen(true);
                          }}
                          className="bg-surface text-on-surface p-2 rounded-full hover:scale-110 transition-transform shadow-md flex items-center justify-center"
                          title="Adjust Framing"
                        >
                          <span className="material-symbols-outlined text-sm">crop</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedImageFile(null);
                            setOriginalImageFile(null);
                            setFormData((prev) => ({ ...prev, cover_image_url: "" }));
                            if (eventFileInputRef.current) eventFileInputRef.current.value = "";
                          }}
                          className="bg-error text-on-error p-2 rounded-full hover:scale-110 transition-transform shadow-md flex items-center justify-center"
                          title="Remove image"
                        >
                          <span className="material-symbols-outlined text-sm">delete</span>
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setIsCropModalOpen(true); }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-headline font-bold hover:bg-primary/15 transition-colors"
                      >
                        <span className="material-symbols-outlined text-base">crop</span>
                        Adjust Framing
                      </button>
                      <span className="text-xs font-headline font-bold text-on-surface-variant">
                        {selectedImageFile ? selectedImageFile.name : "Cover Image"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-2">Event Description</label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows="5"
              placeholder="Provide the exciting details about your event..."
              required
              minLength={20}
              className="w-full bg-surface border border-outline-variant/30 rounded-xl px-4 py-3 text-sm text-on-background focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all resize-y"
            ></textarea>
          </div>

          <div className="pt-6 mt-8 border-t border-outline-variant/20 flex items-center justify-end gap-4">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="px-6 py-3 bg-transparent hover:bg-surface-container text-on-surface-variant font-bold text-sm rounded-xl transition-all active:scale-[0.98]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-8 py-3 bg-primary text-on-primary font-bold text-sm rounded-xl hover:bg-primary/90 transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shadow-sm"
            >
              {submitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  Submitting...
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px]">send</span>
                  Submit for Review
                </>
              )}
            </button>
          </div>
        </form>
          </div>
        </div>

        <div className="lg:col-span-5 xl:col-span-4 hidden lg:block">
          <div className="sticky top-28">
            <h3 className="text-xs font-bold text-on-surface-variant uppercase tracking-wider mb-4 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              Live Preview
            </h3>
            <div className="bg-white rounded-3xl p-6 border border-outline-variant/20 shadow-sm relative">
              <div className="pointer-events-none">
                <div className="bg-surface rounded-3xl overflow-hidden border border-outline-variant/20 shadow-sm flex flex-col h-full">
                  <div className="relative w-full aspect-video bg-surface-container-high/30 overflow-hidden flex-shrink-0">
                    {(selectedImagePreviewUrl || formData.cover_image_url) ? (
                      <img src={selectedImagePreviewUrl || formData.cover_image_url} alt="Cover" className="w-full h-full object-cover" />
                    ) : (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-on-surface-variant/40">
                         <span className="material-symbols-outlined text-4xl mb-2">image</span>
                         <span className="text-xs font-bold uppercase tracking-wider">Cover Image</span>
                      </div>
                    )}

                    {formData.category && (
                      <div className="absolute top-4 left-4 bg-background/90 backdrop-blur-md px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider text-on-background shadow-sm">
                        {formData.category.replace('_', ' ')}
                      </div>
                    )}
                  </div>

                  <div className="p-5 flex flex-col flex-1">
                    <div className="flex items-center gap-2 mb-3 text-primary text-xs font-bold uppercase tracking-wider">
                      <span className="material-symbols-outlined text-[16px]">calendar_month</span>
                      <span>{previewStartIso ? new Date(previewStartIso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : 'Date & Time'}</span>
                    </div>

                    <h3 className="font-headline font-bold text-xl text-on-background mb-2 line-clamp-2">
                      {formData.title || "Your Event Title"}
                    </h3>

                    <div className="flex items-center gap-2 text-on-surface-variant text-sm mb-4">
                      <span className="material-symbols-outlined text-[18px]">
                        {formData.is_online ? "language" : "location_on"}
                      </span>
                      <span className="truncate">
                        {formData.is_online ? "Online event" : formData.location_name || "Event Location"}
                      </span>
                    </div>

                    <p className="text-on-surface-variant text-sm line-clamp-3 mb-6 flex-1 min-h-[60px]">
                      {formData.description || "Provide the exciting details about your event to attract students..."}
                    </p>

                    <div className="mt-auto">
                      <div className="w-full py-3 rounded-xl bg-surface-container-low text-on-surface-variant font-bold text-sm border border-outline-variant/30 flex items-center justify-center gap-2">
                        <span className="material-symbols-outlined text-[18px]">local_activity</span>
                        Get Tickets
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <ImageCropModal
        isOpen={isCropModalOpen}
        imageFile={originalImageFile || selectedImageFile}
        title="Frame Event Cover"
        subtitle="Choose which part will be showcased on the event banner (16:9 Wide recommended)."
        aspectOptions={EVENT_ASPECT_OPTIONS}
        initialAspectId="16:9"
        onCropComplete={(croppedFile) => {
          setSelectedImageFile(croppedFile);
        }}
        onClose={() => setIsCropModalOpen(false)}
      />
    </div>
    </>
  );
}

export default CreateEvent;
