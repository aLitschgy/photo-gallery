<script lang="ts">
  import { onMount } from "svelte";
  import justifiedLayout from "justified-layout";
  import PhotoSwipeLightbox from "photoswipe/lightbox";
  import PhotoSwipe from "photoswipe";
  import PhotoSwipeDynamicCaption from "photoswipe-dynamic-caption-plugin";
  import "photoswipe/style.css";
  import "photoswipe-dynamic-caption-plugin/photoswipe-dynamic-caption-plugin.css";
  import { type GalleryImage } from "$lib/types/gallery";
  import { getLicense } from "$lib/licenses";

  export let images: GalleryImage[] = [];

  let galleryContainer: HTMLDivElement;
  let lightbox: PhotoSwipeLightbox | null = null;
  let containerWidth = 0;

  function escapeHtml(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /** HTML de la légende (description optionnelle + licence), tout est échappé */
  function buildCaption(img: GalleryImage | undefined): string {
    if (!img) return "";

    const license = getLicense(img.license);
    const label = escapeHtml(license.label);
    const title = escapeHtml(license.name);
    const licenseHtml = license.url
      ? `<a href="${escapeHtml(license.url)}" target="_blank" rel="license noopener noreferrer" title="${title}">${label}</a>`
      : `<span title="${title}">${label}</span>`;

    const description = img.description?.trim();
    const descriptionHtml = description
      ? `<p class="pswp-caption-description">${escapeHtml(description)}</p>`
      : "";

    return `${descriptionHtml}<p class="pswp-caption-license">${licenseHtml}</p>`;
  }

  function renderGallery() {
    if (!galleryContainer || images.length === 0) return;

    containerWidth = galleryContainer.clientWidth;
    const aspectRatios = images.map((img) => img.width / img.height);

    const layout = justifiedLayout(aspectRatios, {
      containerWidth,
      targetRowHeight: 300,
      boxSpacing: 10,
    });

    if (layout && typeof layout.containerHeight === "number") {
      galleryContainer.style.height = layout.containerHeight + "px";
    }

    // Clean up previous lightbox
    if (lightbox) {
      lightbox.destroy();
      lightbox = null;
    }

    // Initialize PhotoSwipe
    setTimeout(() => {
      lightbox = new PhotoSwipeLightbox({
        gallery: "#gallery",
        children: ".item",
        pswpModule: PhotoSwipe,
        paddingFn: (viewportSize) =>
          viewportSize.x < 600
            ? { top: 0, bottom: 0, left: 0, right: 0 }
            : { top: 30, bottom: 30, left: 70, right: 70 },
      });
      // Le plugin injecte la légende via innerHTML : elle est construite
      // à partir des données de la photo, avec échappement systématique.
      new PhotoSwipeDynamicCaption(lightbox, {
        type: "auto",
        captionContent: (slide: any) => {
          const index = Number(slide.data.element?.dataset.index);
          return buildCaption(images[index]);
        },
      });
      lightbox.init();
    }, 100);

    return layout;
  }

  let resizeTimeout: NodeJS.Timeout;
  function handleResize() {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      renderGallery();
    }, 150);
  }

  onMount(() => {
    renderGallery();
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      if (lightbox) {
        lightbox.destroy();
      }
    };
  });

  // Re-render quand les images changent
  $: if (images && images.length > 0 && galleryContainer) {
    renderGallery();
  }

  $: layout =
    images.length > 0 && containerWidth > 0
      ? (() => {
          const aspectRatios = images.map((img) => img.width / img.height);
          return justifiedLayout(aspectRatios, {
            containerWidth,
            targetRowHeight: 300,
            boxSpacing: 10,
          });
        })()
      : null;
</script>

<div
  id="gallery"
  class="gallery"
  bind:this={galleryContainer}
  bind:clientWidth={containerWidth}
>
  {#if layout}
    {#each images as img, i}
      <a
        href={img.src}
        data-pswp-width={img.width}
        data-pswp-height={img.height}
        class="item"
        data-index={i}
        style="position: absolute; left: {layout.boxes[i].left}px; top: {layout
          .boxes[i].top}px; width: {layout.boxes[i].width}px; height: {layout
          .boxes[i].height}px;"
      >
        <img
          src={img.thumb || img.src}
          alt={img.description ?? ""}
          style="width: {layout.boxes[i].width}px; height: {layout.boxes[i]
            .height}px; object-fit: cover;"
        />
      </a>
    {/each}
  {/if}
</div>

<style>
  .gallery {
    position: relative;
    width: 100%;
  }

  .item {
    display: block;
    overflow: hidden;
    cursor: pointer;
  }

  .item img {
    display: block;
    object-fit: cover;
  }

  /* Légende affichée par le plugin (hors du composant, d'où :global) */
  :global(.pswp__dynamic-caption) {
    color: var(--ctp-mocha-text, #cdd6f4);
    font-size: 0.95rem;
    line-height: 1.5;
  }

  :global(.pswp__dynamic-caption--aside) {
    max-width: 320px;
    padding: 20px 20px 20px 24px;
    margin-top: 70px;
  }

  :global(.pswp__dynamic-caption--below) {
    max-width: 700px;
    padding: 15px 0 0;
  }

  :global(.pswp__dynamic-caption--mobile) {
    background: rgba(5, 5, 5, 0.75);
    padding: 12px 16px;
  }

  :global(.pswp-caption-description) {
    margin: 0 0 0.75em;
    white-space: pre-line;
  }

  :global(.pswp-caption-license) {
    margin: 0;
    font-size: 0.8rem;
    color: var(--ctp-mocha-subtext0, #a6adc8);
  }

  :global(.pswp-caption-license a) {
    color: var(--ctp-mocha-blue, #89b4fa);
    text-decoration: none;
  }

  :global(.pswp-caption-license a:hover) {
    text-decoration: underline;
  }
</style>
