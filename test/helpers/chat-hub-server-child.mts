// Chạy dist/server.mjs của Kênh Chat trong tiến trình riêng để test có thể kill khi xong
// (server có timer và pool PostgreSQL không có cách đóng từ ngoài).
const { server } = await import('../../backend/chat-hub/dist/server.mjs');
server.listen(0, '127.0.0.1', () => process.send!({ port: (server.address() as { port: number }).port }));
