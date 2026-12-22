import { apiRequest } from "./apiClient";

export interface PostOfficeOption {
  name: string;
  branchType: string;
  deliveryStatus: string;
  circle: string;
  district: string;
  division: string;
  region: string;
  block: string;
  state: string;
}

export interface PincodeLookupResponse {
  pincode: string;
  state: string;
  stateCode?: string;
  district: string | null;
  city: string;
  postOffices: PostOfficeOption[];
  multiplePostOffices: boolean;
  suggestedLocality: string | null;
  provider: string;
}

export async function lookupIndianPincode(
  pincode: string,
  signal?: AbortSignal
): Promise<PincodeLookupResponse> {
  const clean = pincode.trim();
  const res = await apiRequest<PincodeLookupResponse>(
    `/api/public/pincode/${encodeURIComponent(clean)}`,
    {
      method: "GET",
    }
  );
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  return res;
}
