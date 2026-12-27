<script lang="ts">
  import { site } from '../../config';
  import { copy } from '../../content/en';
</script>

<footer>
  <div class="body">
    <div class="notes">
      <p>{copy.footer.note}</p>
      <p>{copy.footer.age}</p>
    </div>
    <div class="links">
      <a href={site.app.terms}>{copy.footer.terms}</a>
      <a href={site.app.privacy}>{copy.footer.privacy}</a>
      <span>{copy.footer.copyright}</span>
    </div>
  </div>
</footer>

<style>
  footer {
    padding: 34px max(var(--gutter), env(safe-area-inset-right)) 34px
      max(var(--gutter), env(safe-area-inset-left));
    background: var(--night);
    color: var(--bone-dim);
    font-size: 15px;
  }

  .body {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 14px 40px;
    max-width: var(--column);
    margin: 0 auto;
  }

  .notes {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 62ch;
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    gap: 6px 24px;
  }

  a,
  span {
    display: inline-flex;
    align-items: center;
    min-width: 44px;
    min-height: 44px;
  }
</style>
