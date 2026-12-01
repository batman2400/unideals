import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { useRoleContext } from "../../lib/RoleContext";
import {
  getPartnerBrand,
  PARTNER_BRAND_REQUIRED_MESSAGE,
} from "../../lib/partnerBrand";
import OfferStructureFields from "../../components/OfferStructureFields";
import {
  OFFER_TYPE_OPTIONS,
  isOfferValueRequired,
  offerColumnPayload,
  offerDraftFromRow,
  validateOfferDraft,
  validateSchedule,
} from "../../lib/dealOffer";
import { asHttpUrl } from "../../lib/httpUrl";
import { LOCATION_ADDRESS_MAX, LOCATION_NAME_MAX, validateLocation } from "../../lib/place";
import { uploadDealImage } from "../../lib/dealImageUpload";
import {
  IMAGE_UPLOAD_TIMEOUT_MESSAGE,
  IMAGE_UPLOAD_TIMEOUT_MS,
  SAVE_TIMEOUT_MS,
  tookTooLongMessage,
  withTimeout,
} from "../../lib/withTimeout";
import { toDatetimeLocalValue } from "../../lib/comingSoon";
import { OFFICIAL_CATEGORIES, normalizeCategory } from "../../lib/categories";
import ImageCropModal from "../../components/ImageCropModal";
import { DEAL_ASPECT_OPTIONS } from "../../lib/imageCropUtils";

const CATEGORY_OPTIONS = OFFICIAL_CATEGORIES;
const TYPE_OPTIONS = ["Online", "In-Store"];

const INITIAL_FORM = {
  title: "",
  brand: "",
  discount: "",
  type: "Online",
  category: "Fashion",
  imageUrl: "",
  description: "",
  redemptionCode: "",
  start_time: "",
  end_time: "",
  store_url: "",
  location_name: "",
  location_address: "",
  show_start_date: false,
  show_end_date: false,
};

function EditDeal() {
  const { id } = useParams();
  const {
    user,
    role,
    loading: roleLoading,
    error: roleError,
  } = useRoleContext();

  const [formData, setFormData] = useState(INITIAL_FORM);
  const [offerType, setOfferType] = useState("percentage_off");
  const [offerValue, setOfferValue] = useState("");
  const [freebieKind, setFreebieKind] = useState("item");
  const [minSpend, setMinSpend] = useState("");
  const [saleExtraPercent, setSaleExtraPercent] = useState("");
  const [offpeakEnabled, setOffpeakEnabled] = useState(false);
  const [offpeakDays, setOffpeakDays] = useState([]);
  const [offpeakStart, setOffpeakStart] = useState("");
  const [offpeakEnd, setOffpeakEnd] = useState("");
  const [partnerBrand, setPartnerBrand] = useState("");
  const [partnerBrandId, setPartnerBrandId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [selectedImageFile, setSelectedImageFile] = useState(null);
  const [originalImageFile, setOriginalImageFile] = useState(null);
  const [selectedImagePreviewUrl, setSelectedImagePreviewUrl] = useState("");
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const isMountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const fileInputRef = useRef(null);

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

  useEffect(() => {
    let active = true;

    async function fetchDealForEdit() {
      if (roleLoading) {
        return;
      }

      if (roleError) {
        setError(roleError || "Unable to verify role.");
        setLoading(false);
        return;
      }

      if (role !== "partner" && role !== "admin") {
        setError("Only partners or admins can edit offers from this page.");
        setLoading(false);
        return;
      }

      if (!user?.id) {
        setError("Unable to load partner profile.");
        setLoading(false);
        return;
      }

      setError("");

      const dealId = Number(id);
      if (!Number.isFinite(dealId)) {
        setError("Invalid offer id.");
        setLoading(false);
        return;
      }

      const {
        brandId,
        brandName,
        category: rawBrandCategory,
        error: brandError,
      } = await getPartnerBrand(user.id);

      if (!active) return;

      if (brandError) {
        setError(brandError || "Unable to resolve partner brand.");
        setLoading(false);
        return;
      }

      if (!brandName) {
        setError(PARTNER_BRAND_REQUIRED_MESSAGE);
        setLoading(false);
        return;
      }

      setPartnerBrand(brandName);
      setPartnerBrandId(brandId);

      const { data, error: fetchError } = await supabase
        .from("deals")
        .select(
          "id, title, brand, discount, type, category, image_url, description, redemption_code, start_time, end_time, show_start_date, show_end_date, store_url, location_name, location_address, min_spend, sale_extra_percent, freebie_kind, offpeak_days, offpeak_start, offpeak_end",
        )
        .eq("id", dealId)
        .eq("brand_id", brandId)
        .maybeSingle();

      if (!active) return;

      if (fetchError) {
        setError(fetchError.message || "Failed to load offer for editing.");
        setLoading(false);
        return;
      }

      if (!data) {
        setError("Offer not found or you do not have access to edit it.");
        setLoading(false);
        return;
      }

      setFormData({
        title: data.title || "",
        brand: data.brand || brandName,
        discount: data.discount || "",
        type: data.type || "Online",
        category:
          normalizeCategory(data.category) ||
          normalizeCategory(rawBrandCategory) ||
          "Fashion",
        imageUrl: data.image_url || "",
        description: data.description || "",
        redemptionCode: data.redemption_code || "",
        start_time: toDatetimeLocalValue(data.start_time),
        end_time: toDatetimeLocalValue(data.end_time),
        store_url: data.store_url || "",
        location_name: data.location_name || "",
        location_address: data.location_address || "",
        show_start_date: !!data.show_start_date,
        show_end_date: !!data.show_end_date,
      });

      const parsedOffer = offerDraftFromRow(data);
      setOfferType(parsedOffer.offerType);
      setOfferValue(parsedOffer.offerValue);
      setFreebieKind(parsedOffer.freebieKind);
      setMinSpend(parsedOffer.minSpend);
      setSaleExtraPercent(parsedOffer.saleExtraPercent);
      setOffpeakEnabled(parsedOffer.offpeakEnabled);
      setOffpeakDays(parsedOffer.offpeakDays);
      setOffpeakStart(parsedOffer.offpeakStart);
      setOffpeakEnd(parsedOffer.offpeakEnd);
      setLoading(false);
    }

    fetchDealForEdit();

    return () => {
      active = false;
    };
  }, [id, role, roleError, roleLoading, user?.id]);

  const onChange = (event) => {
    const { name, value, type, checked } = event.target;
    const nextValue =
      type === "checkbox"
        ? checked
        : name === "redemptionCode"
          ? value.toUpperCase()
          : value;
    setFormData((prev) => ({ ...prev, [name]: nextValue }));
  };

  const onOfferTypeChange = (event) => {
    const nextType = event.target.value;
    setOfferType(nextType);

    if (!isOfferValueRequired(nextType, freebieKind)) {
      setOfferValue("");
    }
  };

  const handleImageSelect = (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (JPG, PNG, or WEBP).");
      return;
    }
    setError("");
    setOriginalImageFile(file);
    setIsCropModalOpen(true);
  };

  const handleCropComplete = (croppedFile) => {
    setSelectedImageFile(croppedFile);
  };

  const onImageFileChange = (event) => {
    const file = event.target.files?.[0] || null;
    handleImageSelect(file);
  };

  const offerDraft = {
    offerType,
    offerValue,
    freebieKind,
    minSpend,
    saleExtraPercent,
    offpeakEnabled,
    offpeakDays,
    offpeakStart,
    offpeakEnd,
  };
  const offerColumns = offerColumnPayload(offerDraft);
  const offerPreview = offerColumns.discount;
  const offerFieldError = validateOfferDraft(offerDraft);
  const scheduleFieldError =
    formData.start_time || formData.end_time
      ? validateSchedule(formData.start_time, formData.end_time)
      : "";

  const validate = () => {
    const requiredKeys = [
      "title",
      "brand",
      "type",
      "category",
      "redemptionCode",
    ];
    const hasOffer = String(offerPreview).trim().length > 0;
    const hasImage =
      !!selectedImageFile || String(formData.imageUrl).trim().length > 0;

    return (
      requiredKeys.every((key) => String(formData[key]).trim().length > 0) &&
      hasOffer &&
      hasImage
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    // A ref closes the double-click window that `disabled={saving}` leaves
    // open, since setSaving only takes effect on re-render.
    if (inFlightRef.current) return;

    setError("");
    setSuccessMessage("");

    if ((role !== "partner" && role !== "admin") || !user?.id) {
      setError("Access denied. Partner role required.");
      return;
    }

    if (!partnerBrand) {
      setError(PARTNER_BRAND_REQUIRED_MESSAGE);
      return;
    }

    if (!offerPreview) {
      setError("Please choose the offer details.");
      return;
    }

    const offerError = validateOfferDraft(offerDraft);
    if (offerError) {
      setError(offerError);
      return;
    }

    const scheduleError = validateSchedule(formData.start_time, formData.end_time);
    if (scheduleError) {
      setError(scheduleError);
      return;
    }

    const trimmedStoreUrl = String(formData.store_url || "").trim();
    if (formData.type === "Online" && trimmedStoreUrl && !asHttpUrl(trimmedStoreUrl)) {
      setError("Store URL must start with http:// or https://.");
      return;
    }

    const isInStore = formData.type === "In-Store";
    const locationError = isInStore
      ? validateLocation(
          { name: formData.location_name, address: formData.location_address },
          { required: true, subject: "Store" },
        )
      : "";
    if (locationError) {
      setError(locationError);
      return;
    }

    if (!selectedImageFile && !formData.imageUrl.trim()) {
      setError("Please upload an image or provide an image URL.");
      return;
    }

    if (!validate()) {
      setError("Please complete all required fields.");
      return;
    }

    inFlightRef.current = true;
    setSaving(true);

    try {
      let effectiveImageUrl = formData.imageUrl.trim();
      const normalizedRedemptionCode = formData.redemptionCode
        .trim()
        .toUpperCase();

      if (selectedImageFile) {
        const { publicUrl } = await withTimeout(
          uploadDealImage({
            file: selectedImageFile,
            userId: user.id,
            brandName: partnerBrand,
          }),
          IMAGE_UPLOAD_TIMEOUT_MS,
          IMAGE_UPLOAD_TIMEOUT_MESSAGE,
        );

        effectiveImageUrl = publicUrl;
      }

      const payload = {
        title: formData.title.trim(),
        brand: partnerBrand,
        brand_id: partnerBrandId,
        discount: offerColumns.discount,
        min_spend: offerColumns.min_spend,
        sale_extra_percent: offerColumns.sale_extra_percent,
        freebie_kind: offerColumns.freebie_kind,
        offpeak_days: offerColumns.offpeak_days,
        offpeak_start: offerColumns.offpeak_start,
        offpeak_end: offerColumns.offpeak_end,
        type: formData.type,
        category: formData.category,
        image_url: effectiveImageUrl,
        description: formData.description.trim() || null,
        redemption_code: normalizedRedemptionCode,
        start_time: formData.start_time
          ? new Date(formData.start_time).toISOString()
          : new Date().toISOString(),
        end_time: formData.end_time
          ? new Date(formData.end_time).toISOString()
          : null,
        show_start_date: !!formData.show_start_date,
        show_end_date: !!formData.show_end_date,
        store_url:
          formData.type === "Online" ? asHttpUrl(trimmedStoreUrl) : null,
        location_name: isInStore ? formData.location_name.trim() : null,
        location_address: isInStore ? formData.location_address.trim() : null,
      };

      const { data, error: updateError } = await withTimeout(
        supabase
          .from("deals")
          .update(payload)
          .eq("id", Number(id))
          .eq("brand_id", partnerBrandId)
          .select("id")
          .maybeSingle(),
        SAVE_TIMEOUT_MS,
        tookTooLongMessage(
          "Saving the offer",
          "the changes may already have been saved.",
        ),
      );

      if (!isMountedRef.current) return;

      if (updateError) {
        throw updateError;
      }

      if (!data) {
        setError("Update blocked. You can only edit your own brand offers.");
        return;
      }

      setFormData((prev) => ({ ...prev, imageUrl: effectiveImageUrl }));
      setSelectedImageFile(null);

      setSuccessMessage("Offer updated successfully.");
    } catch (submitError) {
      if (!isMountedRef.current) return;
      if (submitError?.code === "23505") {
        setError(
          "Promo code already exists for this brand. Please use a unique code.",
        );
      } else {
        setError(
          submitError?.message || "Could not update offer. Please try again.",
        );
      }
    } finally {
      inFlightRef.current = false;
      if (!isMountedRef.current) return;
      setSaving(false);
    }
  };

  if (roleLoading || loading) {
    return (
      <section className="max-w-[1440px] mx-auto px-6 md:px-8 py-8 md:py-16 animate-fade-in">
        <div className="min-h-[45vh] flex items-center justify-center">
          <div className="flex items-center gap-3 text-on-surface-variant">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-headline font-bold">
              Loading offer editor...
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-[1440px] mx-auto px-6 md:px-8 py-8 md:py-16 animate-fade-in">
      <div className="flex items-center justify-between gap-4 mb-8 flex-wrap">
        <div>
          <span className="text-xs font-bold tracking-[0.3em] text-primary uppercase block mb-2">
            Partner Portal
          </span>
          <h1 className="font-headline font-extrabold text-3xl md:text-4xl tracking-tighter text-on-background mb-2">
            Edit Offer
          </h1>
          <p className="text-on-surface-variant text-sm md:text-base max-w-2xl">
            Update your offer details for your assigned brand.
          </p>
        </div>

        <Link
          to="/partner"
          className="inline-flex items-center gap-1.5 text-sm font-headline font-bold text-primary hover:underline"
        >
          <span className="material-symbols-outlined text-base">
            arrow_back
          </span>
          Back to Dashboard
        </Link>
      </div>

      <div className="bg-surface rounded-2xl border border-outline-variant/20 p-6 md:p-8 shadow-sm">
        {error && (
          <div className="mb-5 flex items-start gap-2 bg-error/10 border border-error/20 rounded-lg px-4 py-3">
            <span className="material-symbols-outlined text-error text-lg flex-shrink-0 mt-0.5">
              error
            </span>
            <p className="text-error text-sm font-bold">{error}</p>
          </div>
        )}

        {successMessage && (
          <div className="mb-5 flex items-start gap-2 bg-primary-container/30 border border-primary/20 rounded-lg px-4 py-3">
            <span className="material-symbols-outlined text-primary text-lg flex-shrink-0 mt-0.5">
              check_circle
            </span>
            <p className="text-primary text-sm font-bold">{successMessage}</p>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 md:grid-cols-2 gap-5"
        >
          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Title
            </label>
            <input
              name="title"
              type="text"
              value={formData.title}
              onChange={onChange}
              disabled={saving}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
            />
          </div>

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Brand
            </label>
            <div className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body text-on-surface-variant">
              {partnerBrand || "Not Assigned"}
            </div>
            <p className="text-[11px] text-on-surface-variant/70 mt-2 font-bold tracking-wide uppercase">
              Assigned by admin.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Offer Type
            </label>
            <select
              name="offerType"
              value={offerType}
              onChange={onOfferTypeChange}
              disabled={saving}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
            >
              {OFFER_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-5">
            <OfferStructureFields
              offerType={offerType}
              offerValue={offerValue}
              onOfferValue={setOfferValue}
              freebieKind={freebieKind}
              onFreebieKind={(kind) => {
                setFreebieKind(kind);
                if (!isOfferValueRequired(offerType, kind)) setOfferValue("");
              }}
              saleExtraPercent={saleExtraPercent}
              onSaleExtraPercent={setSaleExtraPercent}
              minSpend={minSpend}
              onMinSpend={setMinSpend}
              offpeakEnabled={offpeakEnabled}
              onOffpeakEnabled={setOffpeakEnabled}
              offpeakDays={offpeakDays}
              onOffpeakDays={setOffpeakDays}
              offpeakStart={offpeakStart}
              onOffpeakStart={setOffpeakStart}
              offpeakEnd={offpeakEnd}
              onOffpeakEnd={setOffpeakEnd}
              disabled={saving}
              offerFieldError={
                String(offerValue).trim() || saleExtraPercent || minSpend || offpeakEnabled
                  ? offerFieldError
                  : ""
              }
            />
          </div>

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Type
            </label>
            <select
              name="type"
              value={formData.type}
              onChange={onChange}
              disabled={saving}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
            >
              {TYPE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>

          {formData.type === "Online" && (
            <div className="md:col-span-2">
              <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
                Store URL (Optional)
              </label>
              <input
                name="store_url"
                type="url"
                value={formData.store_url}
                onChange={onChange}
                disabled={saving}
                placeholder="https://example.com/checkout"
                className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
              />
              <p className="text-[11px] text-on-surface-variant/70 mt-2 font-bold tracking-wide uppercase">
                http or https only. Shown after the student reveals the promo code.
              </p>
            </div>
          )}

          {formData.type === "In-Store" && (
            <>
              <div>
                <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
                  Store name
                </label>
                <input
                  name="location_name"
                  value={formData.location_name}
                  onChange={onChange}
                  disabled={saving}
                  maxLength={LOCATION_NAME_MAX}
                  placeholder="e.g. Cargills Food City"
                  className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
                  Address
                </label>
                <input
                  name="location_address"
                  value={formData.location_address}
                  onChange={onChange}
                  disabled={saving}
                  maxLength={LOCATION_ADDRESS_MAX}
                  placeholder="Street, city"
                  className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
                />
                <p className="text-[11px] text-on-surface-variant/70 mt-2 font-bold tracking-wide uppercase">
                  Students can open this in Maps, so include the street and city.
                </p>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Category
            </label>
            <select
              name="category"
              value={formData.category}
              onChange={onChange}
              disabled={saving}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
            >
              {Array.from(
                new Set([
                  ...(formData.category ? [formData.category] : []),
                  ...CATEGORY_OPTIONS,
                ]),
              ).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Start / Launch Date & Time
            </label>
            <input
              type="datetime-local"
              name="start_time"
              value={formData.start_time}
              onChange={onChange}
              disabled={saving}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all appearance-auto"
            />
            <p className="text-[11px] text-on-surface-variant/70 mt-2 font-bold tracking-wide uppercase">
              When the deal starts and students can redeem. Leave blank for now. Future date = Coming Soon until then.
            </p>
            <label className="mt-3 flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                name="show_start_date"
                checked={!!formData.show_start_date}
                onChange={onChange}
                disabled={saving}
                className="mt-0.5 h-4 w-4 rounded border-outline-variant/40 text-primary focus:ring-primary/30"
              />
              <span className="text-sm text-on-surface">
                Show start / launch date to students after it goes live
              </span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              End Date & Time (Optional)
            </label>
            <input
              type="datetime-local"
              name="end_time"
              value={formData.end_time}
              onChange={onChange}
              disabled={saving}
              aria-invalid={scheduleFieldError ? "true" : undefined}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all appearance-auto"
            />
            {scheduleFieldError ? (
              <p className="text-error text-xs font-bold mt-2">{scheduleFieldError}</p>
            ) : null}
            <label className="mt-3 flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                name="show_end_date"
                checked={!!formData.show_end_date}
                onChange={onChange}
                disabled={saving}
                className="mt-0.5 h-4 w-4 rounded border-outline-variant/40 text-primary focus:ring-primary/30"
              />
              <span className="text-sm text-on-surface">
                Show end date to students
              </span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Upload New Image
            </label>
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              onChange={onImageFileChange}
              disabled={saving}
              className="hidden"
            />
            <div
              className="relative border-2 border-dashed rounded-xl p-5 text-center transition-all border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-low cursor-pointer"
              onClick={() => fileInputRef.current?.click()}
            >
              {selectedImagePreviewUrl ? (
                <div className="flex flex-col items-center">
                  <div className="w-44 h-36 rounded-xl overflow-hidden border border-outline-variant/20 shadow-md mb-3 relative group bg-surface-container">
                    <img
                      src={selectedImagePreviewUrl}
                      alt="New image preview"
                      className="w-full h-full object-cover"
                    />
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
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        className="bg-error text-on-error p-2 rounded-full hover:scale-110 transition-transform shadow-md flex items-center justify-center"
                        title="Remove"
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
                    <span className="text-xs font-headline font-bold text-on-surface-variant hover:text-on-background">
                      Click to replace
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center py-2">
                  <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center mb-3">
                    <span className="material-symbols-outlined text-2xl text-on-surface-variant">cloud_upload</span>
                  </div>
                  <p className="font-headline font-bold text-sm text-on-background mb-0.5">Click to upload a new image</p>
                  <p className="text-[11px] text-on-surface-variant/70 uppercase tracking-wide">Large photos are resized automatically</p>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Image URL (Optional)
            </label>
            <input
              name="imageUrl"
              type="url"
              value={formData.imageUrl}
              onChange={onChange}
              disabled={saving}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Offer Preview
            </label>
            <input
              type="text"
              value={offerPreview || "Complete offer type/value to preview"}
              readOnly
              disabled
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body"
            />
          </div>

          {(selectedImagePreviewUrl || formData.imageUrl) && (
            <div className="md:col-span-2">
              <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
                Image Preview
              </label>
              <div className="w-full max-w-md overflow-hidden rounded-xl border border-outline-variant/20 bg-surface-container-low">
                <img
                  src={selectedImagePreviewUrl || formData.imageUrl}
                  alt="Offer preview"
                  className="w-full h-52 object-cover"
                />
              </div>
            </div>
          )}

          <div className="md:col-span-2">
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Description (Optional)
            </label>
            <textarea
              name="description"
              rows={4}
              value={formData.description}
              onChange={onChange}
              disabled={saving}
              placeholder="Add short terms or leave empty."
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all resize-y"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold tracking-[0.15em] text-on-surface-variant uppercase mb-2">
              Redemption Code
            </label>
            <input
              name="redemptionCode"
              type="text"
              value={formData.redemptionCode}
              onChange={onChange}
              disabled={saving}
              className="w-full bg-surface-container-low border border-outline-variant/20 rounded-lg px-4 py-3 text-sm font-body focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
            />
            <p className="text-[11px] text-on-surface-variant/70 mt-2 font-bold tracking-wide uppercase">
              Must be unique for your brand.
            </p>
          </div>

          <div className="md:col-span-2 flex items-center justify-end gap-3">
            <Link
              to="/partner"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-outline-variant/20 text-on-surface-variant font-headline font-bold text-sm tracking-tight hover:bg-surface-container-low transition-all"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={
                saving ||
                !formData.title.trim() ||
                !formData.redemptionCode.trim() ||
                !offerPreview ||
                (!selectedImageFile && !formData.imageUrl.trim())
              }
              className="inline-flex items-center gap-2 emerald-gradient text-on-primary px-6 py-3 rounded-lg font-headline font-bold text-sm tracking-tight shadow-md hover:shadow-lg active:scale-[0.98] transition-all disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {saving ? (
                <>
                  <div className="w-4 h-4 border-2 border-on-primary border-t-transparent rounded-full animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-lg">
                    save
                  </span>
                  Save Changes
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      <ImageCropModal
        isOpen={isCropModalOpen}
        imageFile={originalImageFile || selectedImageFile}
        title="Frame Deal Image"
        subtitle="Choose which part will be showcased on student deal cards (1:1 Square recommended)."
        aspectOptions={DEAL_ASPECT_OPTIONS}
        initialAspectId="16:9"
        onCropComplete={handleCropComplete}
        onClose={() => setIsCropModalOpen(false)}
      />
    </section>
  );
}

export default EditDeal;
