/** Tệp thành data URL; tệp hỏng thì báo lỗi chứ không treo. */
export const readDataUrl = (file: Blob) => new Promise<string>((ok, no) => {
  const reader = new FileReader();
  reader.onload = () => ok(reader.result as string);
  reader.onerror = () => no(new Error("Không đọc được tệp"));
  reader.readAsDataURL(file);
});
