// Message box rules shared by the API and the UI (docs/feature-message-box.md).

export const MESSAGE_BOX_VISIBILITIES = ["members", "admins"] as const;
export type MessageBoxVisibility = (typeof MESSAGE_BOX_VISIBILITIES)[number];
export const MESSAGE_BOX_MAX_LENGTH = 1000;
export const MESSAGE_BOX_MAX_PROMPT_LENGTH = 2000;
