"use client";
// The reads and writes of Οικονομικά. One root, `["finance", …]`, for everything this screen caches; the raw answer of each
// route is what the cache holds. Nothing of the figures goes to browser storage.
import type { ApiError } from "@nomodesk/api-client";
import type {
  BusinessDateResponse,
  FinanceStatementResponse,
  Invoice,
  InvoiceListResponse,
  RecordInvoiceRequest,
  RecordPaymentRequest,
} from "@nomodesk/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient, type UseMutationResult, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/lib/api";

export const FINANCE_ROOT = ["finance"] as const;
export const STATEMENT_KEY = ["finance", "statement"] as const;
export const INVOICES_KEY = ["finance", "invoices"] as const;
export const BUSINESS_DATE_KEY = ["finance", "business-date"] as const;
/** The re-read after a write that got no answer. Its own key, so a failed check never turns the table on screen into an error. */
export const INVOICE_CHECK_KEY = ["finance", "invoice-check"] as const;

export function useStatement(): UseQueryResult<FinanceStatementResponse> {
  return useQuery({ queryKey: STATEMENT_KEY, queryFn: () => api.request("financeStatement") });
}

export function useInvoices(): UseQueryResult<InvoiceListResponse> {
  return useQuery({ queryKey: INVOICES_KEY, queryFn: () => api.request("invoicesList", {}) });
}

/** The Athens date of the business clock. The browser clock is never used: until this arrives the date fields stay empty. */
export function useBusinessDate(): UseQueryResult<BusinessDateResponse> {
  return useQuery({ queryKey: BUSINESS_DATE_KEY, queryFn: () => api.request("businessDate"), staleTime: 5 * 60_000 });
}

/** After any write the statement and the list of invoices read again (the client card shows no finance). */
export function refreshFinance(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: STATEMENT_KEY }),
    queryClient.invalidateQueries({ queryKey: INVOICES_KEY }),
  ]);
}

/**
 * Re-reads the list of invoices from the API (never from the cache). Used after a write that got no answer, to learn whether
 * it was stored. The answer is not kept; the figures on screen read again, since a stored write changed them.
 */
export async function readInvoicesAgain(queryClient: QueryClient): Promise<Invoice[]> {
  const list = await queryClient.fetchQuery({
    queryKey: INVOICE_CHECK_KEY,
    queryFn: () => api.request("invoicesList", {}),
    staleTime: 0,
    gcTime: 0,
  });
  void refreshFinance(queryClient);
  return list.invoices;
}

export function useRecordInvoice(): UseMutationResult<Invoice, ApiError, RecordInvoiceRequest> {
  const queryClient = useQueryClient();
  return useMutation<Invoice, ApiError, RecordInvoiceRequest>({
    mutationKey: ["finance", "record-invoice"],
    mutationFn: (body) => api.request("invoiceRecord", { body }),
    onSuccess: () => refreshFinance(queryClient),
  });
}

export function useRecordPayment(invoiceId: string): UseMutationResult<Invoice, ApiError, RecordPaymentRequest> {
  const queryClient = useQueryClient();
  return useMutation<Invoice, ApiError, RecordPaymentRequest>({
    mutationKey: ["finance", "record-payment", invoiceId],
    mutationFn: (body) => api.request("paymentRecord", { params: { invoiceId }, body }),
    onSuccess: () => refreshFinance(queryClient),
  });
}

export function useDeleteInvoice(): UseMutationResult<unknown, ApiError, string> {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, string>({
    mutationKey: ["finance", "delete-invoice"],
    mutationFn: (invoiceId) => api.request("invoiceDelete", { params: { invoiceId } }),
    onSuccess: () => refreshFinance(queryClient),
  });
}

export function useDeletePayment(): UseMutationResult<unknown, ApiError, string> {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, string>({
    mutationKey: ["finance", "delete-payment"],
    mutationFn: (paymentId) => api.request("paymentDelete", { params: { paymentId } }),
    onSuccess: () => refreshFinance(queryClient),
  });
}
