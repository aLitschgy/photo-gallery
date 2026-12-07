<script lang="ts">
  import { page } from "$app/stores";
  import { ImageOff, TriangleAlert, ArrowLeft } from "lucide-svelte";

  $: notFound = $page.status === 404;
  $: title = notFound ? "Page introuvable" : "Une erreur est survenue";
  $: description = notFound
    ? "Aucune photo ne correspond à cette adresse. Le tag recherché n'existe peut-être pas, ou il ne contient plus de photos."
    : "Le serveur n'a pas pu afficher cette page. Réessayez dans quelques instants.";
</script>

<svelte:head>
  <title>{$page.status} - {title}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="error-page">
  <div class="icon" aria-hidden="true">
    {#if notFound}
      <ImageOff size={56} strokeWidth={1.5} />
    {:else}
      <TriangleAlert size={56} strokeWidth={1.5} />
    {/if}
  </div>
  <p class="status">{$page.status}</p>
  <h1>{title}</h1>
  <p class="description">{description}</p>
  <a class="back" href="/">
    <ArrowLeft size={18} />
    Retour à la galerie
  </a>
</main>

<style>
  @import "@catppuccin/palette/css/catppuccin.css";

  :global(body) {
    margin: 0;
    padding: 0;
    font-family: Arial, sans-serif;
    background-color: #050505;
    color: var(--ctp-mocha-text);
  }

  .error-page {
    min-height: 100vh;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 2rem 1.5rem;
    text-align: center;
  }

  .icon {
    color: var(--ctp-mocha-overlay1);
  }

  .status {
    margin: 0;
    font-size: clamp(4.5rem, 18vw, 8rem);
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.04em;
    background: linear-gradient(
      135deg,
      var(--ctp-mocha-lavender) 0%,
      var(--ctp-mocha-mauve) 100%
    );
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }

  h1 {
    margin: 0;
    font-size: 1.5rem;
    font-weight: 600;
    color: var(--ctp-mocha-text);
  }

  .description {
    margin: 0 0 1rem;
    max-width: 32rem;
    line-height: 1.5;
    color: var(--ctp-mocha-subtext0);
  }

  .back {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.7rem 1.4rem;
    border-radius: 999px;
    background-color: var(--ctp-mocha-lavender);
    color: var(--ctp-mocha-crust);
    font-weight: 600;
    text-decoration: none;
    transition:
      background-color 0.2s,
      transform 0.1s ease;
  }

  .back:hover {
    background-color: var(--ctp-mocha-mauve);
    transform: translateY(-1px);
  }

  .back:focus-visible {
    outline: 2px solid var(--ctp-mocha-lavender);
    outline-offset: 3px;
  }
</style>
