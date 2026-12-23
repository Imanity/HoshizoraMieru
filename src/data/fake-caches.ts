/** 测试用的 CacheStorage：Node 没有提供，这里只实现用到的部分 */
class FakeCache {
  private readonly entries = new Map<string, Response>();

  async match(key: string) {
    return this.entries.get(key)?.clone();
  }
  async put(key: string, response: Response) {
    this.entries.set(key, response);
  }
  async delete(key: string) {
    return this.entries.delete(key);
  }
  async keys() {
    return Array.from(this.entries.keys(), (url) => ({ url }));
  }
}

export function fakeCaches() {
  const stores = new Map<string, FakeCache>();
  const storage = {
    async open(name: string) {
      const store = stores.get(name) ?? new FakeCache();
      stores.set(name, store);
      return store;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  return storage as unknown as CacheStorage;
}
