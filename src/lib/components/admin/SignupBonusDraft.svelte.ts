/**
 * Unsaved edits of the sign-up bonus card. The admin page owns it, because switching tabs destroys
 * the card. `null` means "not edited": that field shows the server's value and is never sent.
 */
export class SignupBonusDraft {
  tokens = $state<string | null>(null);
  dailyLimit = $state<string | null>(null);
}
