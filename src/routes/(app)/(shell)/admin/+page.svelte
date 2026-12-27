<script lang="ts">
  import { resolveHomeRoute } from '$lib/product/home';
  import { goto } from '$app/navigation';
  import { currentUser, isAdmin, isSuperAdmin } from '$lib/stores/auth';
  import { appDisplayName } from '$lib/stores/product';
  import AdminTabBar from '$lib/components/admin/AdminTabBar.svelte';
  import AdminUsersTab from '$lib/components/admin/AdminUsersTab.svelte';
  import AdminOrgsTab from '$lib/components/admin/AdminOrgsTab.svelte';
  import AdminModelsTab from '$lib/components/admin/AdminModelsTab.svelte';
  import AdminPaymentsTab from '$lib/components/admin/AdminPaymentsTab.svelte';
  import AdminPricingTab from '$lib/components/admin/AdminPricingTab.svelte';
  import AdminManageTab from '$lib/components/admin/AdminManageTab.svelte';
  import AdminBroadcastTab from '$lib/components/admin/AdminBroadcastTab.svelte';
  import AdminHealthTab from '$lib/components/admin/AdminHealthTab.svelte';
  import AdminProviderRegistry from '$lib/components/admin/AdminProviderRegistry.svelte';
  import AdminFeedbackTab from '$lib/components/admin/AdminFeedbackTab.svelte';
  import { SignupBonusDraft } from '$lib/components/admin/SignupBonusDraft.svelte';
  import AppVersionBadge from '$lib/components/shared/AppVersionBadge.svelte';

  let activeTab = $state('users');
  const signupBonusDraft = new SignupBonusDraft();

  let appTitle = $derived($appDisplayName);

  // Redirect non-admin users immediately
  $effect(() => {
    if ($currentUser && !$isAdmin) {
      void resolveHomeRoute().then((route) => goto(route, { replaceState: true }));
    }
  });
</script>

<svelte:head>
  <title>Admin — {appTitle}</title>
</svelte:head>

<div class="admin-page">
  <AppVersionBadge />

  <AdminTabBar {activeTab} ontabchange={(id) => (activeTab = id)} showManageTab={$isSuperAdmin} />

  <div class="admin-content">
    {#if activeTab === 'users'}
      <AdminUsersTab />
    {:else if activeTab === 'orgs'}
      <AdminOrgsTab />
    {:else if activeTab === 'models'}
      <AdminModelsTab />
    {:else if activeTab === 'payments'}
      <AdminPaymentsTab />
    {:else if activeTab === 'pricing'}
      <AdminPricingTab {signupBonusDraft} />
    {:else if activeTab === 'broadcast'}
      <AdminBroadcastTab />
    {:else if activeTab === 'health' && $isAdmin}
      <AdminHealthTab />
    {:else if activeTab === 'feedback' && $isAdmin}
      <AdminFeedbackTab />
    {:else if activeTab === 'admins' && $isSuperAdmin}
      <AdminManageTab />
    {:else if activeTab === 'providers' && $isSuperAdmin}
      <AdminProviderRegistry />
    {/if}
  </div>
</div>

<style>
  .admin-page {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  .admin-content {
    flex: 1;
    overflow-y: auto;
  }
</style>
