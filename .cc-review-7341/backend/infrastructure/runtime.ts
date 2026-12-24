/** Cổng duy nhất của ChannelCue; mọi module (webhook tunnel, CORS, origin tin cậy) đọc từ đây. */
export const PORT = Number(process.env.PORT || 8788);
