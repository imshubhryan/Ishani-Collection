import type { CustomerOrder } from "../account/types/account.types";
import { apiRequest } from "../shared/api/apiClient";
import type { RazorpayCheckoutConfig } from "./razorpayClient";

export interface CheckoutOrderPayload {
  items: Array<{
    productId?: string;
    slug?: string;
    variantId?: string;
    colour?: string;
    quantity: number;
  }>;
  shippingAddress: {
    fullName: string;
    phone: string;
    houseNumber?: string;
    street?: string;
    locality?: string;
    postOffice?: string;
    line1: string;
    line2?: string;
    landmark?: string;
    city: string;
    district?: string;
    state: string;
    pincode: string;
    country?: string;
  };
  paymentMethod: "razorpay" | "upi" | "card" | "netbanking" | "cod";
  couponCode?: string | null;
}

export interface CheckoutOrderResponse {
  order: CustomerOrder;
  paymentRequired: boolean;
  razorpay?: RazorpayCheckoutConfig;
}

export interface VerifyPaymentResponse {
  order: CustomerOrder;
  alreadyVerified: boolean;
  status: "paid" | "verification_pending";
}

export const paymentApiService = {
  async createCheckoutOrder(
    payload: CheckoutOrderPayload
  ): Promise<CheckoutOrderResponse> {
    const res = await apiRequest<{ success: true; data: CheckoutOrderResponse }>(
      "/api/account/checkout",
      {
        method: "POST",
        body: payload,
      }
    );
    return res.data;
  },

  async retryOrderPayment(orderId: string): Promise<CheckoutOrderResponse> {
    const res = await apiRequest<{ success: true; data: CheckoutOrderResponse }>(
      `/api/account/orders/${orderId}/razorpay-order`,
      {
        method: "POST",
      }
    );
    return res.data;
  },

  async verifyRazorpayPayment(payload: {
    orderId: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }): Promise<VerifyPaymentResponse> {
    const res = await apiRequest<{ success: true; data: VerifyPaymentResponse }>(
      "/api/account/payments/razorpay/verify",
      {
        method: "POST",
        body: payload,
      }
    );
    return res.data;
  },

  async recordRazorpayFailure(payload: {
    orderId: string;
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    reason?: string;
    dismissed?: boolean;
  }): Promise<{ order: CustomerOrder }> {
    const res = await apiRequest<{
      success: true;
      data: { order: CustomerOrder };
    }>("/api/account/payments/razorpay/failure", {
      method: "POST",
      body: payload,
    });
    return res.data;
  },

  async validateCoupon(
    code: string,
    subtotalPaise: number
  ): Promise<{ code: string; discountPaise: number }> {
    const res = await apiRequest<{
      success: true;
      data: {
        coupon: { code: string };
        discountPaise: number;
      };
    }>("/api/account/coupons/validate", {
      method: "POST",
      body: { code, subtotalPaise },
    });
    return {
      code: res.data.coupon.code,
      discountPaise: res.data.discountPaise,
    };
  },
};
