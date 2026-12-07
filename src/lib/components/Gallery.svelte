<script lang="ts">
  import { onMount } from "svelte";
  import { beforeNavigate } from "$app/navigation";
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

  /**
   * HTML de la légende : description, tags (liens vers /tag), puis crédits
   * « auteur – licence ». Tout le contenu venant de la base est échappé.
   */
  function buildCaption(img: GalleryImage | undefined): string {
    if (!img) return "";

    const description = img.description?.trim();
    const descriptionHtml = description
      ? `<p class="pswp-caption-description">${escapeHtml(description)}</p>`
      : "";

    // Les tags système (préfixe "_", ex. _hidden) ne sont jamais affichés.
    const tags = (img.tags ?? []).filter((tag) => !tag.name.startsWith("_"));
    const tagsHtml = tags.length
      ? `<ul class="pswp-caption-tags">${tags
          .map(
            (tag) =>
              `<li><a class="pswp-caption-tag" href="/${encodeURIComponent(tag.name)}">${escapeHtml(tag.name)}</a></li>`,
          )
          .join("")}</ul>`
      : "";

    const license = getLicense(img.license);
    const label = escapeHtml(license.label);
    const title = escapeHtml(license.name);
    const licenseHtml = license.url
      ? `<a href="${escapeHtml(license.url)}" target="_blank" rel="license noopener noreferrer" title="${title}">${label}</a>`
      : `<span title="${title}">${label}</span>`;
    const author = img.author?.trim();
    const authorHtml = author
      ? `<span class="pswp-caption-author">${escapeHtml(author)}</span> – `
      : "";

    return `${descriptionHtml}${tagsHtml}<p class="pswp-caption-credits">${authorHtml}${licenseHtml}</p>`;
  }

  // Un clic sur un tag de la légende navigue côté client : on retire la
  // lightbox immédiatement. PhotoSwipe ignore close()/destroy() tant que
  // l'animation d'ouverture n'est pas finie, d'où le passage forcé en
  // « destruction » dans ce cas.
  beforeNavigate(() => {
    const pswp = lightbox?.pswp as
      | (NonNullable<PhotoSwipeLightbox["pswp"]> & { isDestroying: boolean })
      | undefined;
    if (!pswp) return;
    if (!pswp.opener.isOpen) {
      pswp.isDestroying = true;
    }
    pswp.destroy();
  });

  /**
   * Crée la lightbox une seule fois : PhotoSwipe lit les éléments .item de
   * #gallery au moment du clic, inutile de la recréer quand les images changent.
   */
  function initLightbox() {
    lightbox = new PhotoSwipeLightbox({
      gallery: galleryContainer,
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
    initLightbox();
    renderGallery();
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      lightbox?.destroy();
      lightbox = null;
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

  :global(.pswp-caption-tags) {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 0.75em;
    padding: 0;
    list-style: none;
  }

  :global(.pswp-caption-tag) {
    display: inline-block;
    padding: 2px 10px;
    border-radius: 999px;
    border: 1px solid var(--ctp-mocha-surface2, #585b70);
    background: var(--ctp-mocha-surface0, #313244);
    color: var(--ctp-mocha-text, #cdd6f4);
    font-size: 0.8rem;
    line-height: 1.5;
    text-decoration: none;
    transition:
      background-color 0.15s,
      border-color 0.15s;
  }

  :global(.pswp-caption-tag:hover),
  :global(.pswp-caption-tag:focus-visible) {
    background: var(--ctp-mocha-surface1, #45475a);
    border-color: var(--ctp-mocha-blue, #89b4fa);
  }

  :global(.pswp-caption-credits) {
    margin: 0;
    font-size: 0.8rem;
    color: var(--ctp-mocha-subtext0, #a6adc8);
  }

  :global(.pswp-caption-credits a) {
    color: var(--ctp-mocha-blue, #89b4fa);
    text-decoration: none;
  }

  :global(.pswp-caption-credits a:hover) {
    text-decoration: underline;
  }
</style>
