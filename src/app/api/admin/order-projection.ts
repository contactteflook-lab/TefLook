type ProjectionResult = { error: { code?: string; message: string } | null };
export type ProjectedOrderRow = Record<string, unknown> & {
  id: string;
  items?: Record<string, unknown>[] | null;
};

// Older installations can lack columns added after the orders table was created.
export function createOrderProjection(columns: readonly string[]) {
  let selected = [...columns];
  return async <T extends ProjectionResult>(read: (selection: string) => PromiseLike<T>): Promise<T> => {
    for (;;) {
      const result = await read(selected.join(","));
      const error = result.error;
      if (error?.code !== "42703" && error?.code !== "PGRST204") return result;

      const missing = /column (?:orders\.)?"?(\w+)"? does not exist/i.exec(error.message)?.[1] ??
        /the '(\w+)' column of 'orders'/i.exec(error.message)?.[1];
      if (!missing || missing === "id" || missing === "created_at" || !selected.includes(missing)) return result;
      selected = missing === "total_mad" ? selected.map((column) => column === missing ? "total_price" : column)
        : selected.filter((column) => column !== missing);
    }
  };
}
