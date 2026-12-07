<script lang="ts">
  import { onMount, createEventDispatcher } from "svelte";
  import type { GalleryImage } from "$lib/types/gallery";
  import {
    getAllTags,
    createTag as createTagApi,
    getPhotoTags,
    getPhotoHidden,
    addTagToPhoto as addTagApi,
    removeTagFromPhoto as removeTagApi,
    setPhotoHidden as setPhotoHiddenApi,
    updatePhotoDetails as updatePhotoDetailsApi,
  } from "$lib/api/admin";
  import {
    AUTHOR_MAX_LENGTH,
    DEFAULT_LICENSE,
    DESCRIPTION_MAX_LENGTH,
    LICENSES,
    getLicense,
  } from "$lib/licenses";
  import { Tag, X, Plus, HelpCircle, FileText, Save } from "lucide-svelte";
  import TagChip from "$lib/components/admin/TagChip.svelte";

  export let photo: GalleryImage;
  export let onClose: () => void;

  const dispatch = createEventDispatcher<{
    photoUpdated: void;
  }>();

  let allTags: { id: number; name: string }[] = [];
  let photoTags: { id: number; name: string }[] = [];
  let displayedTags: { id: number; name: string }[] = [];
  let newTagName = "";
  let isCreatingTag = false;
  let tagError = "";
  let isHidden = false;

  // Description, auteur et licence
  let savedDescription = photo.description ?? "";
  let savedAuthor = photo.author ?? "";
  let author = savedAuthor;
  let savedLicense = getLicense(photo.license ?? DEFAULT_LICENSE).id;
  let description = savedDescription;
  let license = savedLicense;
  let isSavingDetails = false;
  let detailsError = "";
  let detailsSaved = false;

  $: detailsDirty =
    description.trim() !== savedDescription ||
    author.trim() !== savedAuthor ||
    license !== savedLicense;
  $: if (detailsDirty) detailsSaved = false;

  $: filename = photo.src.split("/").pop()!;

  async function loadTags() {
    allTags = await getAllTags();
  }

  async function loadPhotoTags() {
    photoTags = await getPhotoTags(filename);
    displayedTags = photoTags;
  }

  async function loadHiddenState() {
    isHidden = await getPhotoHidden(filename);
  }

  async function toggleHidden() {
    const newHidden = !isHidden;
    const result = await setPhotoHiddenApi(filename, newHidden);
    if (result.success) {
      isHidden = newHidden;
      await Promise.all([loadPhotoTags(), loadHiddenState()]);
      dispatch("photoUpdated");
    } else {
      alert(result.error);
    }
  }

  async function saveDetails() {
    isSavingDetails = true;
    detailsError = "";

    const result = await updatePhotoDetailsApi(filename, {
      description: description.trim() || null,
      author: author.trim() || null,
      license,
    });

    if (result.success && result.data) {
      savedDescription = result.data.description ?? "";
      savedAuthor = result.data.author ?? "";
      savedLicense = result.data.license;
      author = savedAuthor;
      description = savedDescription;
      license = savedLicense;
      detailsSaved = true;
      dispatch("photoUpdated");
    } else {
      detailsError = result.error || "Erreur lors de l'enregistrement";
    }

    isSavingDetails = false;
  }

  async function createTag() {
    if (!newTagName.trim()) return;

    isCreatingTag = true;
    tagError = "";

    const result = await createTagApi(newTagName);
    if (result.success) {
      newTagName = "";
      await loadTags();
    } else {
      tagError = result.error || "Erreur lors de la création du tag";
    }
    isCreatingTag = false;
  }

  async function addTagToPhoto(tagId: number) {
    const result = await addTagApi(filename, tagId);
    if (result.success) {
      await loadPhotoTags();
      dispatch("photoUpdated");
    } else {
      alert(result.error);
    }
  }

  async function removeTagFromPhoto(tagId: number) {
    const result = await removeTagApi(filename, tagId);
    if (result.success) {
      await loadPhotoTags();
      dispatch("photoUpdated");
    } else {
      alert(result.error);
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      onClose();
    }
  }

  onMount(() => {
    window.addEventListener("keydown", handleKeydown);

    loadTags();
    loadPhotoTags();
    loadHiddenState();

    return () => {
      window.removeEventListener("keydown", handleKeydown);
    };
  });
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<!-- svelte-ignore a11y-no-static-element-interactions -->
<div class="side-panel-overlay" on:click={onClose}></div>
<div class="side-panel">
  <div class="side-panel-header">
    <h3>Gestion de la photo</h3>
    <button class="close-btn" on:click={onClose}>
      <X size={24} />
    </button>
  </div>

  <div class="side-panel-content">
    <div class="photo-preview">
      <img src={photo.thumb} alt="" />
    </div>

    <div class="visibility-section">
      <div class="visibility-row">
        <label class="visibility-label" for="hidden-toggle">
          Cacher la photo
          <span class="tooltip-wrapper">
            <HelpCircle size={14} />
            <span class="tooltip-text"
              >Cacher les photos de la page d'accueil (la photo sera toujours
              visible par son tag)</span
            >
          </span>
        </label>
        <button
          id="hidden-toggle"
          class="toggle-switch"
          class:active={isHidden}
          on:click={toggleHidden}
          role="switch"
          aria-checked={isHidden}
        >
          <span class="toggle-thumb"></span>
        </button>
      </div>
    </div>

    <form class="details-section" on:submit|preventDefault={saveDetails}>
      <h4><FileText size={18} /> Description et crédits</h4>

      <label class="field-label" for="photo-description">
        Description <span class="optional">(optionnelle)</span>
      </label>
      <textarea
        id="photo-description"
        class="details-input"
        rows="4"
        maxlength={DESCRIPTION_MAX_LENGTH}
        placeholder="Lieu, contexte, matériel…"
        bind:value={description}
      ></textarea>

      <label class="field-label" for="photo-author">
        Auteur <span class="optional">(optionnel)</span>
      </label>
      <input
        id="photo-author"
        class="details-input"
        type="text"
        maxlength={AUTHOR_MAX_LENGTH}
        placeholder="Nom affiché avant la licence"
        bind:value={author}
      />

      <label class="field-label" for="photo-license">Licence</label>
      <select id="photo-license" class="details-input" bind:value={license}>
        {#each LICENSES as option (option.id)}
          <option value={option.id}>
            {option.label}{option.id === DEFAULT_LICENSE ? " (par défaut)" : ""}
          </option>
        {/each}
      </select>
      <p class="license-name">{getLicense(license).name}</p>

      <div class="details-actions">
        <button
          type="submit"
          class="save-details-btn"
          disabled={isSavingDetails || !detailsDirty}
        >
          <Save size={16} />
          Enregistrer
        </button>
        {#if detailsSaved}
          <span class="details-saved" role="status">Enregistré</span>
        {/if}
      </div>
      {#if detailsError}
        <div class="tag-error">{detailsError}</div>
      {/if}
    </form>

    <div class="tags-section">
      <h4><Tag size={18} /> Tags de cette photo</h4>
      <div class="photo-tags">
        {#if displayedTags.length === 0}
          <p class="no-tags">Aucun tag pour cette photo</p>
        {:else}
          {#each displayedTags as tag (tag.id)}
            <TagChip
              label={tag.name}
              removable={true}
              on:remove={() => removeTagFromPhoto(tag.id)}
            />
          {/each}
        {/if}
      </div>
    </div>

    <div class="add-tag-section">
      <h4>Ajouter un tag existant</h4>
      <div class="available-tags">
        {#each allTags.filter((t) => !photoTags.some((pt) => pt.id === t.id)) as tag (tag.id)}
          <button
            type="button"
            class="tag-chip-button"
            on:click={() => addTagToPhoto(tag.id)}
          >
            <TagChip label={tag.name} />
          </button>
        {:else}
          <p class="no-tags">Tous les tags sont déjà appliqués</p>
        {/each}
      </div>
    </div>

    <div class="create-tag-section">
      <h4>Créer un nouveau tag</h4>
      <form on:submit|preventDefault={createTag} class="create-tag-form">
        <input
          type="text"
          bind:value={newTagName}
          placeholder="Nom du tag"
          class="tag-input"
        />
        <button
          type="submit"
          class="create-tag-btn"
          disabled={isCreatingTag || !newTagName.trim()}
        >
          <Plus size={16} />
          Créer
        </button>
      </form>
      {#if tagError}
        <div class="tag-error">{tagError}</div>
      {/if}
    </div>
  </div>
</div>

<style>
  @import "@catppuccin/palette/css/catppuccin.css";

  .side-panel-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: rgba(0, 0, 0, 0.5);
    z-index: 999;
  }

  .side-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: var(--admin-panel-width);
    max-width: var(--admin-panel-max-width);
    background-color: var(--ctp-mocha-base);
    border-left: 1px solid var(--ctp-mocha-overlay0);
    z-index: 1000;
    display: flex;
    flex-direction: column;
    animation: slideIn var(--admin-transition-slow) ease-out;
  }

  @keyframes slideIn {
    from {
      transform: translateX(100%);
    }
    to {
      transform: translateX(0);
    }
  }

  .side-panel-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: var(--admin-card-padding);
    border-bottom: 1px solid var(--ctp-mocha-overlay0);
  }

  .side-panel-header h3 {
    margin: 0;
    font-size: var(--admin-text-lg);
    color: var(--ctp-mocha-text);
  }

  .close-btn {
    background: none;
    border: none;
    color: var(--ctp-mocha-text);
    cursor: pointer;
    padding: var(--admin-space-xs);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--admin-radius-sm);
    transition: background-color var(--admin-transition-normal);
  }

  .close-btn:hover {
    background-color: var(--ctp-mocha-surface0);
  }

  .side-panel-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--admin-card-padding);
  }

  /* ===== Visibility toggle ===== */
  .visibility-section {
    margin-bottom: var(--admin-space-xl);
    padding-bottom: var(--admin-space-xl);
    border-bottom: 1px solid var(--ctp-mocha-overlay0);
  }

  .visibility-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--admin-gap-md);
  }

  .visibility-label {
    display: flex;
    align-items: center;
    gap: var(--admin-space-xs);
    font-size: var(--admin-text-sm);
    color: var(--ctp-mocha-text);
    user-select: none;
  }

  .tooltip-wrapper {
    position: relative;
    display: inline-flex;
    align-items: center;
    color: var(--ctp-mocha-subtext0);
    cursor: default;
  }

  .tooltip-text {
    visibility: hidden;
    opacity: 0;
    position: absolute;
    bottom: calc(100% + var(--admin-radius-md));
    left: 50%;
    transform: translateX(-50%);
    width: 220px;
    background-color: var(--ctp-mocha-surface2);
    color: var(--ctp-mocha-text);
    font-size: var(--admin-text-xs);
    line-height: 1.4;
    padding: var(--admin-space-sm) var(--admin-space-md);
    border-radius: var(--admin-radius-md);
    border: 1px solid var(--ctp-mocha-overlay0);
    pointer-events: none;
    transition: opacity var(--admin-transition-fast);
    z-index: 10;
    white-space: normal;
  }

  .tooltip-wrapper:hover .tooltip-text {
    visibility: visible;
    opacity: 1;
  }

  .toggle-switch {
    flex-shrink: 0;
    width: 44px;
    height: 24px;
    border-radius: 12px;
    border: none;
    background-color: var(--ctp-mocha-overlay0);
    cursor: pointer;
    padding: 2px;
    transition: background-color var(--admin-transition-normal);
    display: flex;
    align-items: center;
  }

  .toggle-switch.active {
    background-color: var(--ctp-mocha-mauve);
  }

  .toggle-thumb {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background-color: var(--ctp-mocha-base);
    transition: transform 0.2s;
    display: block;
  }

  .toggle-switch.active .toggle-thumb {
    transform: translateX(20px);
  }

  /* ===== Photo preview ===== */
  .photo-preview {
    margin-bottom: var(--admin-space-xl);
    border-radius: var(--admin-radius-lg);
    overflow: hidden;
    border: 1px solid var(--ctp-mocha-overlay0);
  }

  .photo-preview img {
    width: 100%;
    display: block;
  }

  /* ===== Description & licence ===== */
  .details-section {
    display: flex;
    flex-direction: column;
    gap: var(--admin-space-sm);
    margin-bottom: var(--admin-space-xl);
    padding-bottom: var(--admin-space-xl);
    border-bottom: 1px solid var(--ctp-mocha-overlay0);
  }

  .field-label {
    font-size: var(--admin-text-sm);
    color: var(--ctp-mocha-text);
  }

  .optional {
    color: var(--ctp-mocha-subtext0);
  }

  .details-input {
    padding: var(--admin-input-padding);
    background-color: var(--ctp-mocha-surface0);
    border: 1px solid var(--ctp-mocha-overlay0);
    border-radius: var(--admin-input-radius);
    color: var(--ctp-mocha-text);
    font-family: inherit;
    font-size: var(--admin-text-sm);
  }

  textarea.details-input {
    resize: vertical;
  }

  .details-input:focus {
    outline: none;
    border-color: var(--ctp-mocha-blue);
  }

  .license-name {
    margin: 0;
    font-size: var(--admin-text-xs);
    color: var(--ctp-mocha-subtext0);
  }

  .details-actions {
    display: flex;
    align-items: center;
    gap: var(--admin-gap-md);
  }

  .save-details-btn {
    display: flex;
    align-items: center;
    gap: var(--admin-space-xs);
    padding: var(--admin-btn-padding-md);
    background-color: var(--ctp-mocha-blue);
    color: var(--ctp-mocha-base);
    border: none;
    border-radius: var(--admin-btn-radius);
    cursor: pointer;
    font-size: var(--admin-text-sm);
    font-weight: 500;
    transition: background-color var(--admin-transition-normal);
  }

  .save-details-btn:hover:not(:disabled) {
    background-color: var(--ctp-mocha-sapphire);
  }

  .save-details-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .details-saved {
    font-size: var(--admin-text-sm);
    color: var(--ctp-mocha-green);
  }

  .tags-section,
  .add-tag-section,
  .create-tag-section {
    margin-bottom: var(--admin-space-xl);
  }

  .details-section h4,
  .tags-section h4,
  .add-tag-section h4,
  .create-tag-section h4 {
    margin: 0 0 var(--admin-space-md) 0;
    font-size: var(--admin-text-md);
    color: var(--ctp-mocha-text);
    display: flex;
    align-items: center;
    gap: var(--admin-gap-sm);
  }

  .photo-tags {
    display: flex;
    flex-wrap: wrap;
    gap: var(--admin-gap-sm);
  }

  .no-tags {
    color: var(--ctp-mocha-subtext0);
    font-style: italic;
    margin: 0;
  }

  .available-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .tag-chip-button {
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
  }

  .tag-chip-button :global(.tag-chip) {
    transition: all 0.2s;
  }

  .tag-chip-button:hover :global(.tag-chip) {
    background-color: var(--ctp-mocha-surface1);
    border-color: var(--ctp-mocha-blue);
  }

  .create-tag-form {
    display: flex;
    gap: var(--admin-gap-sm);
  }

  .tag-input {
    flex: 1;
    padding: var(--admin-input-padding);
    background-color: var(--ctp-mocha-surface0);
    border: 1px solid var(--ctp-mocha-overlay0);
    border-radius: var(--admin-input-radius);
    color: var(--ctp-mocha-text);
    font-size: var(--admin-text-sm);
  }

  .tag-input:focus {
    outline: none;
    border-color: var(--ctp-mocha-blue);
  }

  .create-tag-btn {
    display: flex;
    align-items: center;
    gap: var(--admin-space-xs);
    padding: var(--admin-btn-padding-md);
    background-color: var(--ctp-mocha-blue);
    color: var(--ctp-mocha-base);
    border: none;
    border-radius: var(--admin-btn-radius);
    cursor: pointer;
    font-size: var(--admin-text-sm);
    font-weight: 500;
    transition: background-color var(--admin-transition-normal);
  }

  .create-tag-btn:hover:not(:disabled) {
    background-color: var(--ctp-mocha-sapphire);
  }

  .create-tag-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .tag-error {
    margin-top: var(--admin-space-sm);
    padding: var(--admin-space-sm);
    background-color: color-mix(
      in srgb,
      var(--ctp-mocha-red) 12%,
      var(--ctp-mocha-surface0)
    );
    color: var(--ctp-mocha-red);
    border: 1px solid var(--ctp-mocha-red);
    border-radius: var(--admin-radius-sm);
    font-size: var(--admin-text-sm);
  }
</style>
