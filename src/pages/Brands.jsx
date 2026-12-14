/**
 * Brands Page (/brands)
 *
 * Partner directory — shows a card for each unique brand
 * derived from Supabase deals, with deal count and a link to
 * view their deals.
 */
import { Link, useSearchParams } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import { useDeals } from "../lib/useDeals";
import { supabase } from "../lib/supabaseClient";
import { slugify, SITE_URL, DEFAULT_OG_IMAGE, DEFAULT_OG_IMAGE_WIDTH, DEFAULT_OG_IMAGE_HEIGHT } from "../lib/seo";
import DealsLoader from "../components/DealsLoader";

function Brands() {
  const { deals, loading, error } = useDeals();
  const [searchParams] = useSearchParams();
  const query = (searchParams.get("q") || "").trim();
  const [partners, setPartners] = useState([]);
  const [hiddenNames, setHiddenNames] = useState([]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("brands")
      .select("name, category, logo_url, show_in_directory")
      .eq("status", "approved")
      .order("name")
      .then(async (result) => {
        if (cancelled) return;
        if (
          result.error &&
          /show_in_directory/i.test(result.error.message || "")
        ) {
          const fallback = await supabase
            .from("brands")
            .select("name, category, logo_url")
            .eq("status", "approved")
            .order("name");
          if (!cancelled && Array.isArray(fallback.data)) setPartners(fallback.data);
          return;
        }
        if (Array.isArray(result.data)) setPartners(result.data);
      });
    supabase.rpc("hidden_directory_brand_names").then(({ data }) => {
      if (!cancelled && Array.isArray(data)) {
        setHiddenNames(
          data
            .map((row) => String(row?.name || "").trim())
            .filter(Boolean),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Approved partners stay listed after their last deal ends.
  const brands = useMemo(() => {
    const brandMap = {};
    const hidden = new Set(
      hiddenNames.map((name) => String(name).trim().toLowerCase()).filter(Boolean),
    );

    for (const partner of partners) {
      const name = String(partner.name || "").trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (partner.show_in_directory === false) {
        hidden.add(key);
        continue;
      }
      if (brandMap[key]) continue;
      brandMap[key] = {
        name,
        category: partner.category || "Partner",
        deals: [],
        imageUrl: partner.logo_url || "",
      };
    }

    for (const deal of deals) {
      const name = String(deal.brand || "").trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (hidden.has(key)) continue;
      if (!brandMap[key]) {
        brandMap[key] = {
          name,
          category: deal.category,
          deals: [],
          imageUrl: deal.imageUrl,
        };
      }
      brandMap[key].deals.push(deal);
      if (!brandMap[key].imageUrl && deal.imageUrl) {
        brandMap[key].imageUrl = deal.imageUrl;
      }
    }

    return Object.values(brandMap).sort((a, b) => a.name.localeCompare(b.name));
  }, [deals, hiddenNames, partners]);

  const visibleBrands = useMemo(() => {
    if (!query) return brands;
    const needle = query.toLowerCase();
    return brands.filter(
      (brand) =>
        brand.name.toLowerCase().includes(needle) ||
        brand.category?.toLowerCase().includes(needle),
    );
  }, [brands, query]);

  return (
    <section className="max-w-[1440px] mx-auto px-8 py-16">
      <Helmet>
        <title>Top Brand Student Discounts in Sri Lanka | Uni Deals</title>
        <meta
          name="description"
          content="Browse every partner brand offering exclusive student discounts on Uni Deals — from tech and fashion to food and fitness, all across Sri Lanka."
        />
        <link rel="canonical" href={`${SITE_URL}/brands`} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Uni Deals" />
        <meta property="og:title" content="Top Brand Student Discounts in Sri Lanka | Uni Deals" />
        <meta
          property="og:description"
          content="Browse every partner brand offering exclusive student discounts on Uni Deals — from tech and fashion to food and fitness, all across Sri Lanka."
        />
        <meta property="og:url" content={`${SITE_URL}/brands`} />
        <meta property="og:image" content={DEFAULT_OG_IMAGE} />
        <meta property="og:image:width" content={DEFAULT_OG_IMAGE_WIDTH} />
        <meta property="og:image:height" content={DEFAULT_OG_IMAGE_HEIGHT} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Top Brand Student Discounts in Sri Lanka | Uni Deals" />
        <meta
          name="twitter:description"
          content="Browse every partner brand offering exclusive student discounts on Uni Deals — from tech and fashion to food and fitness, all across Sri Lanka."
        />
        <meta name="twitter:image" content={DEFAULT_OG_IMAGE} />
      </Helmet>
      
      {/* Page Header */}
      <div className="mb-16">
        <span className="text-xs font-bold tracking-[0.3em] text-primary uppercase mb-2 block">
          Our Network
        </span>
        <h1 className="font-headline font-extrabold text-5xl md:text-6xl tracking-tighter text-on-background mb-4">
          Partner <span className="text-primary italic">Directory.</span>
        </h1>
        <p className="text-on-surface-variant text-lg max-w-xl">
          Meet the brands that bring exclusive perks to students like you.
        </p>
        {query ? (
          <p className="mt-4 text-sm text-on-surface-variant">
            Showing matches for “{query}”.{" "}
            <Link to="/brands" className="font-bold text-primary hover:underline">
              Clear
            </Link>
          </p>
        ) : null}
      </div>

      {/* Show loader / error */}
      {loading || error ? (
        <DealsLoader loading={loading} error={error} />
      ) : visibleBrands.length === 0 && query ? (
        <div className="rounded-2xl border border-outline-variant/15 bg-surface-container-low px-6 py-16 text-center">
          <p className="font-headline font-bold text-lg text-on-background mb-1">
            No brands match “{query}”
          </p>
          <p className="text-sm text-on-surface-variant mb-6">
            Try another name, or browse the full directory.
          </p>
          <Link
            to="/brands"
            className="inline-flex items-center gap-2 rounded-lg emerald-gradient px-6 py-2.5 font-headline text-sm font-bold text-on-primary shadow-sm hover:shadow-md transition-all"
          >
            Browse all brands
          </Link>
        </div>
      ) : (
        /* Brand Cards Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {visibleBrands.map((brand, index) => (
            <div
              key={brand.name}
              className="group bg-surface-container-low rounded-2xl overflow-hidden hover:shadow-lg transition-all duration-300 border border-outline-variant/10 animate-stagger-in"
              style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}
            >
              {/* Brand image */}
              <div className="aspect-[16/9] overflow-hidden bg-surface-container">
                {brand.imageUrl ? (
                  <img
                    src={brand.imageUrl}
                    alt={brand.name}
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-headline text-2xl font-extrabold text-primary">
                    {brand.name.slice(0, 1)}
                  </div>
                )}
              </div>

              {/* Brand info */}
              <div className="p-6">
                {/* Category badge */}
                <span className="inline-block text-[10px] font-bold uppercase tracking-widest text-primary bg-primary-container/30 px-3 py-1 rounded-full mb-3">
                  {brand.category}
                </span>

                <h3 className="font-headline font-extrabold text-xl tracking-tight text-on-background mb-1">
                  {brand.name}
                </h3>
                <p className="text-on-surface-variant text-sm mb-4">
                  {brand.deals.length === 0
                    ? "No live offers right now"
                    : `${brand.deals.length} exclusive deal${brand.deals.length !== 1 ? "s" : ""}`}
                </p>

                <Link
                  to={`/brand/${slugify(brand.name)}`}
                  className="inline-flex items-center gap-1 text-primary font-headline font-bold text-sm hover:gap-2 transition-all"
                >
                  View Deals
                  <span className="material-symbols-outlined text-lg">
                    arrow_forward
                  </span>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default Brands;
