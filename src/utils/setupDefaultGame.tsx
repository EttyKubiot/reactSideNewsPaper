import {
  BaseDirectory,
  mkdir,
  writeTextFile,
  copyFile,
  exists,
  readTextFile
} from "@tauri-apps/plugin-fs";
// פונקציה שמעבירה קובץ מתוך resources לתוך newspaper/
async function copyMediaFile(folder: "image" | "video" | "audio", fileName: string) {
  const source = `resources/defaults/birthdayGame/${folder}/${fileName}`;
  const destination = `newspaper/birthdayGame/${folder}/${fileName}`;

  console.log(`📦 מנסה להעתיק קובץ מדיה: ${source} → ${destination}`);

  try {
    await copyFile(source, destination, {
      fromPathBaseDir: BaseDirectory.Resource,
      toPathBaseDir: BaseDirectory.AppConfig,
    });
    console.log(`✅ קובץ מדיה הועתק: ${fileName}`);
  } catch (error) {
    console.error(`❌ שגיאה בהעתקת קובץ מדיה ${fileName}:`, error);
  }
}

// קובץ שמכיל את רשימת הקבצים להעתקה (image/video/audio)
async function copyDefaultMediaFiles() {
  const source = "resources/defaults/birthdayGame/files.json";
  const dest = "newspaper/birthdayGame/files.json";

  console.log(`📦 מנסה להעתיק files.json: ${source} → ${dest}`);

  try {
    await copyFile(source, dest, {
      fromPathBaseDir: BaseDirectory.Resource,
      toPathBaseDir: BaseDirectory.AppConfig,
    });
    console.log("✅ files.json הועתק בהצלחה");
  } catch (error) {
    console.error("❌ שגיאה בהעתקת files.json:", error);
    return;
  }

  try {
    const jsonText = await readTextFile(dest, {
      baseDir: BaseDirectory.AppConfig,
    });
    const fileList = JSON.parse(jsonText);

    for (const folder of ["image", "video", "audio"] as const) {
      const files = fileList[folder] || [];
      for (const fileName of files) {
        await copyMediaFile(folder, fileName);
      }
    }
  } catch (error) {
    console.error("❌ שגיאה בקריאת או עיבוד files.json:", error);
  }
}

// פונקציה ראשית – מעתיקה את כל הדיפולטים בהרצה ראשונה
export async function setupDefaultGameIfNeeded() {
   const DISABLE_DEFAULT_GAME_SETUP = true; // ← זה מה שיכבה את ההרצה

  if (DISABLE_DEFAULT_GAME_SETUP) {
    console.log("🚫 יצירת משחק דיפולטיבי מבוטלת זמנית");
    return;
  }
  const flagPath = "newspaper/.defaultGameCopied";
  const flagExists = await exists(flagPath, { baseDir: BaseDirectory.AppConfig });

  if (!flagExists) {
    console.log("🚀 התחלת העתקת דיפולט...");

    // צור תיקיות
    const foldersToCreate = [
      "newspaper/birthdayGame/image",
      "newspaper/birthdayGame/video",
      "newspaper/birthdayGame/audio",
    ];
    for (const folder of foldersToCreate) {
      try {
        await mkdir(folder, { baseDir: BaseDirectory.AppConfig, recursive: true });
        console.log(`📁 נוצרה תיקיה: ${folder}`);
      } catch (error) {
        console.error(`❌ שגיאה ביצירת תיקיה ${folder}:`, error);
      }
    }

    // שאלות
    const source = "resources/defaults/birthdayGame/questions.original.json";
    const dest = "newspaper/birthdayGame/questions.json";

    console.log(`📦 מנסה להעתיק שאלות: ${source} → ${dest}`);

    try {
      await copyFile(source, dest, {
        fromPathBaseDir: BaseDirectory.Resource,
        toPathBaseDir: BaseDirectory.AppConfig,
      });
      console.log("✅ שאלות הועתקו בהצלחה");
    } catch (error) {
      console.error("❌ שגיאה בהעתקת שאלות:", error);
      return;
    }

    // מדיה
    await copyDefaultMediaFiles();

    // flag
    try {
      await writeTextFile(flagPath, "default copied", { baseDir: BaseDirectory.AppConfig });
      console.log("✅ דיפולט הועתק והוזכר ב־flag");
    } catch (error) {
      console.error("❌ שגיאה בכתיבת קובץ flag:", error);
    }
  } else {
    console.log("ℹ️ דיפולט כבר קיים, אין צורך להעתיק שוב");
  }
}
