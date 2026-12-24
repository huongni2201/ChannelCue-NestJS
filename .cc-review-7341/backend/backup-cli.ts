import { backupLayout, createBackup, restoreBackup, verifyBackup } from "./backup.js";
const [action, folder] = process.argv.slice(2);
try {
  if (!folder || !["create","verify","restore"].includes(action)) throw new Error("Cách dùng: backup-cli.js create|verify|restore <thư mục>");
  const layout=backupLayout();
  const result=action==="create"?await createBackup(layout,folder):action==="verify"?await verifyBackup(layout,folder):await restoreBackup(layout,folder);
  console.log("restored" in result ? JSON.stringify(result) : JSON.stringify({files:result.files.length,createdAt:result.createdAt}));
} catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1;}
