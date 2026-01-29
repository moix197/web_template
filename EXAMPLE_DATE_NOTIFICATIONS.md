# Date-Based Notification Helper - Usage Examples

## Generic Helper Function

Located in `@moix197/helpers` - `dateHelpers.ts`

```typescript
import { checkDateNotification } from "@moix197/helpers";

const { shouldNotify, interval, daysRemaining } = checkDateNotification(
    targetDate,        // Date to check against
    [7, 3, 1],         // Notification intervals
    sentNotifications, // Array of already-sent intervals
    1                  // Buffer days (optional, default 1)
);
```

## Use Case 1: Trial Expiry Warnings

**Current Implementation:** `packages/payments/src/helpers/subscriptionLifecycle.ts`

Can be refactored to use the generic helper:

```typescript
import { checkDateNotification } from "@moix197/helpers";

// Inside expireTrials function
for (const subscription of trialSubscriptions) {
    const trialEndDate = new Date(subscription.meta?.trial?.endDate);
    const sentWarningDays = subscription.meta?.trial?.warningsSent || [];

    // Use generic helper
    const { shouldNotify, interval, daysRemaining } = checkDateNotification(
        trialEndDate,
        warningIntervals,  // [7, 3, 1]
        sentWarningDays
    );

    if (shouldNotify) {
        await sendWarningEmail(interval, daysRemaining);
        await trackSentWarning(interval);
    }
}
```

## Use Case 2: Project Deadline Reminders

**Example Worker:** Send reminders when projects are due soon

```typescript
import { checkDateNotification } from "@moix197/helpers";

async function sendProjectDeadlineReminders(deps: any) {
    const { models, sendEmails, getDataFromDb, updateItemFromDb } = deps;

    // Get all active projects with due dates
    const projects = await getDataFromDb({
        category: "projects",
        data: {
            status: { $in: ["active", "in_progress"] },
            dueDate: { $exists: true }
        },
        models,
        populate: { path: "assignees.subjectId" }
    });

    const reminderIntervals = [7, 3, 1]; // 7 days, 3 days, 1 day
    let remindersSent = 0;

    for (const project of projects) {
        const dueDate = new Date(project.dueDate);
        const sentReminders = project.remindersSent || [];

        // Check if reminder should be sent
        const { shouldNotify, interval, daysRemaining } = checkDateNotification(
            dueDate,
            reminderIntervals,
            sentReminders
        );

        if (shouldNotify) {
            console.log(
                `[ProjectReminders] Sending ${interval}-day reminder for project ${project._id}`
            );

            // Get assignee emails
            const recipients = project.assignees?.map(
                (a: any) => a.subjectId?.display?.email
            ).filter(Boolean) || [];

            if (recipients.length > 0) {
                await sendEmails({
                    recipients,
                    subject: `Project "${project.title}" due in ${daysRemaining} days`,
                    body: generateProjectReminderEmail(project, daysRemaining),
                    template: "custom",
                    strategy: "sequential",
                    models
                });

                // Track sent reminder
                await updateItemFromDb({
                    category: "projects",
                    id: project._id.toString(),
                    data: {
                        remindersSent: [...sentReminders, interval]
                    },
                    models
                });

                remindersSent++;
            }
        }
    }

    return { success: true, remindersSent };
}

function generateProjectReminderEmail(project: any, daysRemaining: number): string {
    return `
        <div style="font-family: sans-serif; padding: 20px;">
            <h2>Project Deadline Approaching</h2>
            <p><strong>${project.title}</strong> is due in ${daysRemaining} days.</p>
            <p>Due date: ${new Date(project.dueDate).toLocaleDateString()}</p>
            <p>Status: ${project.status}</p>
            <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${project.tenantSlug}/projects/${project._id}"
               style="background:#3b82f6;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;">
                View Project
            </a>
        </div>
    `;
}
```

## Use Case 3: Task Due Date Notifications

**Example Config Hook:** Send email when task due date approaches

```typescript
// In tasks.ts config
afterUpdate: [
    {
        type: "customAction",
        action: async (data: any, context: any) => {
            const { checkDateNotification } = await import("@moix197/helpers");

            if (!data.dueDate) return;

            const { shouldNotify, interval } = checkDateNotification(
                new Date(data.dueDate),
                [3, 1],  // 3 days and 1 day warnings
                data.remindersSent || []
            );

            if (shouldNotify) {
                const { sendEmails } = await import("@moix197/mailer");

                // Send to assignee
                if (data.assignedTo?.display?.email) {
                    await sendEmails({
                        recipients: [data.assignedTo.display.email],
                        subject: `Task "${data.title}" due in ${interval} days`,
                        body: `Your task "${data.title}" is due soon.`,
                        template: "custom",
                        strategy: "sequential",
                        models: context.models
                    });

                    // Track reminder
                    await context.updateItemFromDb({
                        category: "tasks",
                        id: data._id.toString(),
                        data: {
                            remindersSent: [...(data.remindersSent || []), interval]
                        },
                        models: context.models
                    });
                }
            }
        }
    }
]
```

## Use Case 4: Invoice Payment Reminders

**Example Worker:** Send payment reminders for unpaid invoices

```typescript
import { checkDateNotification } from "@moix197/helpers";

async function sendInvoicePaymentReminders(deps: any) {
    const { models, sendEmails, getDataFromDb, updateItemFromDb } = deps;

    // Get all unpaid invoices with due dates
    const invoices = await getDataFromDb({
        category: "invoices",
        data: {
            status: { $in: ["pending", "sent"] },
            dueDate: { $exists: true }
        },
        models,
        populate: { path: "payerCustomerId" }
    });

    const reminderIntervals = [14, 7, 3, 1]; // More intervals for invoices
    let remindersSent = 0;

    for (const invoice of invoices) {
        const dueDate = new Date(invoice.dueDate);
        const sentReminders = invoice.paymentReminders || [];

        const { shouldNotify, interval, daysRemaining } = checkDateNotification(
            dueDate,
            reminderIntervals,
            sentReminders,
            2  // 2-day buffer for daily jobs
        );

        if (shouldNotify) {
            const customerEmail = invoice.payerCustomerId?.email;

            if (customerEmail) {
                await sendEmails({
                    recipients: [customerEmail],
                    subject: `Payment reminder: Invoice ${invoice.invoiceNumber} due in ${daysRemaining} days`,
                    body: generateInvoiceReminderEmail(invoice, daysRemaining),
                    template: "custom",
                    strategy: "sequential",
                    models
                });

                await updateItemFromDb({
                    category: "invoices",
                    id: invoice._id.toString(),
                    data: {
                        paymentReminders: [...sentReminders, interval]
                    },
                    models
                });

                remindersSent++;
            }
        }
    }

    return { success: true, remindersSent };
}
```

## Configuration

### Environment Variables

```env
# Trial expiry intervals (already implemented)
TRIAL_WARNING_INTERVALS=7,3,1

# Project deadline intervals (example)
PROJECT_REMINDER_INTERVALS=7,3,1

# Invoice payment intervals (example)
INVOICE_REMINDER_INTERVALS=14,7,3,1

# Task due date intervals (example)
TASK_REMINDER_INTERVALS=3,1
```

### Database Schema Additions

For tracking sent notifications, add to your models:

```typescript
// Projects model
remindersSent: {
    type: [Number],
    default: []
}

// Tasks model
remindersSent: {
    type: [Number],
    default: []
}

// Invoices model
paymentReminders: {
    type: [Number],
    default: []
}
```

## Benefits

1. **Reusable** - Single function for all date-based notifications
2. **Deduplication** - Tracks sent notifications to avoid spam
3. **Flexible** - Configurable intervals and buffer
4. **Generic** - Works for any date-based reminder scenario
5. **Well-tested** - Central logic that can be thoroughly tested once
6. **Type-safe** - TypeScript interface with clear return type

## Advanced Usage

### Custom Buffer for Different Job Frequencies

```typescript
// For 15-minute jobs (±1 day buffer)
checkDateNotification(dueDate, [7, 3, 1], sent, 1);

// For hourly jobs (±0.5 day buffer)
checkDateNotification(dueDate, [7, 3, 1], sent, 0.5);

// For daily jobs (±2 day buffer)
checkDateNotification(dueDate, [14, 7, 3, 1], sent, 2);
```

### Combining with Lifecycle Hooks

```typescript
// In config afterUpdate hook
afterUpdate: [
    {
        type: "sendEmail",
        condition: {
            // Use custom function to check if notification needed
            customFunction: async (data: any) => {
                const { checkDateNotification } = await import("@moix197/helpers");
                const { shouldNotify } = checkDateNotification(
                    new Date(data.dueDate),
                    [7, 3, 1],
                    data.remindersSent || []
                );
                return shouldNotify;
            }
        },
        // ... email config
    }
]
```
