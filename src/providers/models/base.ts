import { type ClientOptions, Client } from '../../config/client.js';

export abstract class BaseClass {
  protected readonly client: Client;

  constructor(options: ClientOptions = {}) {
    const config: ClientOptions = {
      timeout: 15000,
      ...options,
    };

    this.client = new Client(config);
  }

  protected createSlug(text: string): string {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }
  protected createSearchableTitle(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^\w\s]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .join(' ');
  }
  protected normalizeKey(input: string): string {
    return input
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  protected getMappedValue<T extends string, U extends string>(input: T, mapping: Record<string, U>): U {
    const normalized = this.normalizeKey(input);

    const found = Object.entries(mapping).find(([key]) => this.normalizeKey(key) === normalized);

    if (!found) {
      throw new Error(`Invalid: ${input}. Must be one of: ${Object.keys(mapping).join(', ')}`);
    }

    return found[1] as U;
  }
}
