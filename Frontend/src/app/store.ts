import { configureStore } from "@reduxjs/toolkit";
import authReducer, { clearSession } from "../features/auth/state/authSlice";
import {
  notificationReducer,
  resetNotifications,
} from "../features/notifications/notificationSlice";
import { disconnectNotificationSocket } from "../features/notifications/socketClient";
import { setUnauthorizedHandler } from "../features/shared/api/apiClient";

export const store = configureStore({
  reducer: {
    auth: authReducer,
    notifications: notificationReducer,
  },
});

setUnauthorizedHandler(() => {
  disconnectNotificationSocket();
  store.dispatch(resetNotifications());
  store.dispatch(clearSession());
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
