import { useQueryResult } from '../lib/api/react';
import { api } from '../lib/api/functions';

export function useFeatureFlags() {
  // A failed request uses the defaults too, but must not keep auth pages waiting.
  const { value: flags, loading } = useQueryResult(api.featureFlags.get, {});

  return {
    isDemoMode: flags?.['is_demo_mode'] ?? false,
    isLoginEnabled: flags?.['is_login_enabled'] ?? true,
    isRegistrationEnabled: flags?.['is_registration_enabled'] ?? true,
    isEventCreationEnabled: flags?.['is_event_creation_enabled'] ?? true,
    isUndoInventoryActionsEnabled: flags?.['allow_undo_inventory_actions'] ?? false,
    isPhotoSuggestionsEnabled: flags?.['is_photo_suggestions_enabled'] ?? true,
    isLoading: loading,
  };
}

/**
 * Whether new accounts can be created (Admin → Funktionen). While it loads it counts as
 * open, so the buttons do not flicker. Off, no button leads into the locked form (#334):
 * the backend refuses every new account then, invitations included.
 */
export function useRegistrationOpen(): boolean {
  return useFeatureFlags().isRegistrationEnabled;
}
