export class FakeStorage implements Storage {
  private readonly items = new Map<string, string>();

  failGetItem = false;
  failSetItem = false;
  failRemoveItem = false;

  get length(): number {
    return this.items.size;
  }

  clear(): void {
    this.items.clear();
  }

  getItem(key: string): string | null {
    if (this.failGetItem) throw new DOMException('Storage access denied', 'SecurityError');
    return this.items.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    if (this.failRemoveItem) throw new DOMException('Storage access denied', 'SecurityError');
    this.items.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.failSetItem) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    this.items.set(key, String(value));
  }
}
