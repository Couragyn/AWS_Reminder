import { z } from 'zod';

const DateInputSchema = z.union([
  z
    .string()
    .datetime('Date must be a valid ISO 8601 datetime')
    .refine((date) => new Date(date).getTime() > Date.now(), {
      message: 'Scheduled date must be in the future',
    })
    .refine((date) => new Date(date).getTime() <= Date.now() + 365 * 24 * 60 * 60 * 1000, {
      message: 'Scheduled date must be within 1 year from now',
    }),
  z
    .number()
    .int('Timestamp must be an integer')
    .positive('Timestamp must be positive')
    .refine((timestamp) => timestamp > Date.now(), {
      message: 'Scheduled date must be in the future',
    })
    .refine((timestamp) => timestamp <= Date.now() + 365 * 24 * 60 * 60 * 1000, {
      message: 'Scheduled date must be within 1 year from now',
    }),
]);

export const CreateReminderSchema = z.object({
  title: z
    .string()
    .min(1, 'Title cannot be empty')
    .max(200, 'Title must be 200 characters or less')
    .trim(),
  date: DateInputSchema,
});

export type CreateReminderInput = z.infer<typeof CreateReminderSchema>;

export const UpdateReminderSchema = z
  .object({
    title: z
      .string()
      .min(1, 'Title cannot be empty')
      .max(200, 'Title must be 200 characters or less')
      .trim()
      .optional(),
    date: DateInputSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.title === undefined && data.date === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one field must be provided',
      });
    }
  });

export type UpdateReminderInput = z.infer<typeof UpdateReminderSchema>;

export const ReminderIdSchema = z.string().uuid('Invalid reminder ID format');

export const PaginationSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    lastEvaluatedKey: z
      .string()
      .refine(
        (value) => {
          try {
            const decoded = Buffer.from(value, 'base64').toString();
            JSON.parse(decoded);
            return true;
          } catch {
            return false;
          }
        },
        { message: 'Invalid pagination key format' }
      )
      .optional(),
    sort: z.enum(['asc', 'desc']).default('asc').optional(),
  })
  .strict();

export type PaginationInput = z.infer<typeof PaginationSchema>;

export interface PaginationParams {
  limit?: number;
  lastEvaluatedKey?: string;
}

export function validateInput<T>(
  schema: z.ZodSchema<T>,
  data: unknown
): { success: true; data: T } | { success: false; errors: z.ZodError<any> } {
  const result = schema.safeParse(data);

  if (!result.success) {
    return { success: false, errors: result.error };
  }

  return { success: true, data: result.data };
}
