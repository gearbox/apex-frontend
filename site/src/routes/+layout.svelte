<script lang="ts">
  import '../app.css';
  import appleTouchIcon from '$brand/apple-touch-icon.png';
  import favicon from '$brand/favicon.svg';

  let { children } = $props();
</script>

<svelte:head>
  <link rel="icon" href={favicon} type="image/svg+xml" />
  <link rel="apple-touch-icon" href={appleTouchIcon} />
</svelte:head>

{@render children()}
