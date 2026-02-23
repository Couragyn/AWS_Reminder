import { Reminder } from '../services/interfaces';

export interface ReminderDTO {
  id: string;
  title: string;
  scheduledDate: string;
  createdAt: string;
  sent: boolean;
}

export interface CreateReminderResponseDTO {
  success: boolean;
  reminder: ReminderDTO;
}

export interface ListRemindersResponseDTO {
  success: boolean;
  reminders: ReminderDTO[];
  pagination: {
    limit: number;
    hasMore: boolean;
    lastEvaluatedKey?: string;
  };
}

export interface DeleteReminderResponseDTO {
  success: boolean;
  message: string;
}

export interface UpdateReminderResponseDTO {
  success: boolean;
  reminder: ReminderDTO;
}

export interface ErrorResponseDTO {
  error: string;
  code: string;
  timestamp: string;
  requestId?: string;
}

export function toReminderDTO(reminder: Reminder): ReminderDTO {
  const scheduledDate = new Date(reminder.scheduledDate);
  const createdAt = new Date(reminder.createdAt);

  if (isNaN(scheduledDate.getTime())) {
    throw new Error(`Invalid scheduledDate: ${reminder.scheduledDate}`);
  }
  if (isNaN(createdAt.getTime())) {
    throw new Error(`Invalid createdAt: ${reminder.createdAt}`);
  }

  return {
    id: reminder.id,
    title: reminder.title,
    scheduledDate: scheduledDate.toISOString(),
    createdAt: createdAt.toISOString(),
    sent: reminder.sent || false,
  };
}
