/**
 * A run's task as a person reads it: Friday's own words to an agent ("[Friday] This is an automation…", "Board task "s3": …") are
 * not a title, so the session's name stands in for them (pages-19, shell-41).
 */
export const fridaysOwn = (text: string | undefined): boolean => !!text && /^\s*(?:\[Friday\]|Friday: \[|Board task "|\[Check-in\]|\[Workflow)/.test(text);

export const taskTitle = (task: string | undefined, title: string): string => (task?.trim() && !fridaysOwn(task) ? task : title);
