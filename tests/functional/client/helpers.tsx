import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";

// Shared by the client test files. A file that calls the API still declares its
// own vi.mock("@/lib/api", …), which names the routes the component uses.

// Without retries, so a failed query shows its error at once.
export const testQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

// Pass a client to seed its cache first.
export const renderWithQuery = (ui: ReactElement, client: QueryClient = testQueryClient()) =>
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);

// A response from a mocked apiClient route.
export const reply = (body: unknown = {}, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as never;
