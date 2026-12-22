import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { ApiError } from "../../shared/api/apiClient";
import { authService } from "../services/auth.service";
import type {
  AuthState,
  GoogleLoginPayload,
  LoginPayload,
  UpdateProfilePayload,
  User,
  VerifyEmailPayload,
} from "../types/auth.types";

const initialState: AuthState = {
  user: null,
  status: "idle",
  error: null,
};

interface SerializedErrorInfo {
  message: string;
  code?: string;
}

const toRejectedInfo = (err: unknown): SerializedErrorInfo => {
  if (err instanceof ApiError) {
    return { message: err.message, code: err.code };
  }
  if (err instanceof Error) {
    return { message: err.message };
  }
  return { message: "Something went wrong. Please try again." };
};

export const fetchCurrentUser = createAsyncThunk<
  User,
  void,
  { rejectValue: SerializedErrorInfo }
>("auth/fetchCurrentUser", async (_, { rejectWithValue }) => {
  try {
    const data = await authService.getMe();
    return data.user;
  } catch (err) {
    return rejectWithValue(toRejectedInfo(err));
  }
});

export const loginUser = createAsyncThunk<
  User,
  LoginPayload,
  { rejectValue: SerializedErrorInfo }
>("auth/loginUser", async (payload, { rejectWithValue }) => {
  try {
    const data = await authService.login(payload);
    return data.user;
  } catch (err) {
    return rejectWithValue(toRejectedInfo(err));
  }
});

export const verifyEmailOtp = createAsyncThunk<
  User,
  VerifyEmailPayload,
  { rejectValue: SerializedErrorInfo }
>("auth/verifyEmailOtp", async (payload, { rejectWithValue }) => {
  try {
    const data = await authService.verifyEmail(payload);
    return data.user;
  } catch (err) {
    return rejectWithValue(toRejectedInfo(err));
  }
});

export const googleSignIn = createAsyncThunk<
  User,
  GoogleLoginPayload,
  { rejectValue: SerializedErrorInfo }
>("auth/googleSignIn", async (payload, { rejectWithValue }) => {
  try {
    const data = await authService.googleLogin(payload);
    return data.user;
  } catch (err) {
    return rejectWithValue(toRejectedInfo(err));
  }
});

export const logoutUser = createAsyncThunk<void, void>(
  "auth/logoutUser",
  async () => {
    try {
      await authService.logout();
    } catch {
      // Clear local session even if server cookie was already absent.
    }
  }
);

export const logoutAllDevices = createAsyncThunk<
  void,
  void,
  { rejectValue: SerializedErrorInfo }
>("auth/logoutAllDevices", async (_, { rejectWithValue }) => {
  try {
    await authService.logoutAll();
  } catch (err) {
    return rejectWithValue(toRejectedInfo(err));
  }
});

export const updateUserProfile = createAsyncThunk<
  User,
  UpdateProfilePayload,
  { rejectValue: SerializedErrorInfo }
>("auth/updateUserProfile", async (payload, { rejectWithValue }) => {
  try {
    const data = await authService.updateMe(payload);
    return data.user;
  } catch (err) {
    return rejectWithValue(toRejectedInfo(err));
  }
});

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null;
    },
    clearSession(state) {
      state.user = null;
      state.status = "unauthenticated";
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCurrentUser.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.status = "authenticated";
        state.error = null;
      })
      .addCase(fetchCurrentUser.rejected, (state) => {
        state.user = null;
        state.status = "unauthenticated";
        state.error = null;
      })

      .addCase(loginUser.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.status = "authenticated";
        state.error = null;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.user = null;
        state.status = "unauthenticated";
        state.error = action.payload?.message ?? "Sign in failed.";
      })

      .addCase(verifyEmailOtp.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(verifyEmailOtp.fulfilled, (state, action) => {
        state.user = action.payload;
        state.status = "authenticated";
        state.error = null;
      })
      .addCase(verifyEmailOtp.rejected, (state, action) => {
        state.status = "unauthenticated";
        state.error = action.payload?.message ?? "Email verification failed.";
      })

      .addCase(googleSignIn.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(googleSignIn.fulfilled, (state, action) => {
        state.user = action.payload;
        state.status = "authenticated";
        state.error = null;
      })
      .addCase(googleSignIn.rejected, (state, action) => {
        state.status = "unauthenticated";
        state.error = action.payload?.message ?? "Google sign in failed.";
      })

      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.status = "unauthenticated";
        state.error = null;
      })

      .addCase(logoutAllDevices.fulfilled, (state) => {
        state.user = null;
        state.status = "unauthenticated";
        state.error = null;
      })

      .addCase(logoutAllDevices.rejected, (state, action) => {
        state.error =
          action.payload?.message ?? "Unable to sign out from all active sessions.";
      })

      .addCase(updateUserProfile.fulfilled, (state, action) => {
        state.user = action.payload;
        state.error = null;
      });
  },
});

export const { clearAuthError, clearSession } = authSlice.actions;
export default authSlice.reducer;
