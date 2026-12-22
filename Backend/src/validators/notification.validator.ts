import { z } from "zod";

export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: z
    .string()
    .optional()
    .transform((val) => val === "true"),
  since: z.string().trim().optional(),
});

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
