export type Level2UnityJson = {
  questions: string[];
};

export type Level4UnityJson = {
  triviaItems: Array<{
    questionText: string;
    answers: string[];
    correctIndex: number;
  }>;
  protocolActs: Array<{
    actName: string;
    roles: Array<{
      roleTitle: string;
      scriptLine: string;
    }>;
  }>;
};

export type Level6UnityJson = {
  scenarios: Array<{
    headline: string;
    correctImageName: string;
    decoyImageNames: string[];
  }>;
};

export type UnitySceneJsonTemplate = Level2UnityJson | Level4UnityJson | Level6UnityJson;

const LEVEL2_TEMPLATE: Level2UnityJson = {
  questions: [
    "USER_INPUT",
    "אם הצוות שלנו היה בעל חיים, איזו חיה הוא היה?",
    "איזה מאכל מייצג את ה'טעם' הייחודי שלנו?",
    "איזה חפץ או כלי עבודה הכי חיוני להצלחה שלנו, באופן מטפורי?",
    "אם היינו צריכים לבחור סמל לצוות שלנו, מה היה מופיע בו?",
    "איזו תמונה מתארת את היעד הגדול שאליו אנחנו שואפים להגיע השנה?",
    "אם הצוות היה מבנה אדריכלי, איזה סוג בניין היינו?",
    "איזה פריט לבוש או אקססורי מגדיר את הסגנון המקצועי שלנו?",
    "איזה צבע הכי בולט באנרגיה של הצוות שלנו?",
    "איזו תמונת דרך מתארת את הפרויקט האחרון?",
    "איזה צמח או פרח מתאר את הצמיחה וההתפתחות של הצוות?",
    "אם היית צריך לתאר את 'הכוח הסודי' שלנו בתמונה אחת, מה היא הייתה?",
    "איזו תמונה מייצגת את הדבר שהכי חסר לנו כרגע כדי לפרוץ קדימה?",
  ],
} as const;

const LEVEL4_TEMPLATE: Level4UnityJson = {
  triviaItems: [
    {
      questionText: "מה אורנה ביקשה לאכול ומה הוזמן לה בסוף?",
      answers: [
        "ביקשה חזה עוף יבש, קיבלה סטייק אנטריקוט",
        "ביקשה שניצל בלי ציפוי, קיבלה שווארמה בבגט",
        "ביקשה קבב, קיבלה המבורגר כפול",
      ],
      correctIndex: 1,
    },
    {
      questionText: "איך המנכ\"ל ביקש לרשום את הרוב הגדול של ההוצאה בחשבונית?",
      answers: ["תחת \"ציוד מתכלה\"", "תחת \"נופש חברה\"", "תחת \"השתלמות מקצועית\""],
      correctIndex: 2,
    },
  ],
  protocolActs: [
    {
      actName: "מערכה 1: אנשי הרוח והחזון",
      roles: [
        {
          roleTitle: "בעל המעוף",
          scriptLine: "שמעתם שמביאים לפה רובוט? אני אומר – שיביאו! הוא רואה פיקסלים, אני רואה את העתיד!",
        },
        {
          roleTitle: "היצירתי בנשמה",
          scriptLine: "רובוט עובד לפי פקודות. את הניצוץ שיש לי בעיניים כשיש לי רעיון חדש? את זה אי אפשר לייצר במפעל.",
        },
        {
          roleTitle: "הלב הפועם",
          scriptLine: "הלקוחות שלנו צריכים חום אנושי. רק האמפתיה שלי סוגרת עסקאות, לא יד ממתכת קרה.",
        },
        {
          roleTitle: "האופטימי",
          scriptLine: "רובוטים הם דיכאוניים. הרובוט לא יחזיק מעמד יום אחד בלי החיוך והאנרגיות שאני מביא בבוקר.",
        },
      ],
    },
    {
      actName: "מערכה 2: המוח והביצוע",
      roles: [
        {
          roleTitle: "אשף האלתור",
          scriptLine: "אני רוצה לראות את הרובוט מתמודד עם הבלת\"מים של יום ראשון. המעגלים שלו יישרפו. רק אני יודע לאלתר קסמים.",
        },
        {
          roleTitle: "הבולדוזר",
          scriptLine: "שינסה לעמוד בקצב שלי. עד שהוא ישמן את הצירים, אני כבר סיימתי שלוש משימות וארגנתי את הלו\"ז.",
        },
        {
          roleTitle: "האנליסט",
          scriptLine: "יש לו מעבד חזק, אבל לי יש אינטואיציה. אני מריח צרות מקילומטרים עוד לפני שהן בנתונים.",
        },
        {
          roleTitle: "הלומד המתמיד",
          scriptLine: "רובוט צריך עדכון גרסה. אני משתדרג כל יום תוך כדי תנועה. אני הטכנולוגיה הכי מתקדמת שיש.",
        },
      ],
    },
    {
      actName: "מערכה 3: הלב והחיבור",
      roles: [
        {
          roleTitle: "הפרפקציוניסט",
          scriptLine: "רובוט עושה 'העתק-הדבק'. הטאץ' האישי והמוקפד שאני מכניס לכל פרט? שום אלגוריתם לא יחקה.",
        },
        {
          roleTitle: "הדבק המאחד",
          scriptLine: "איך הוא יעבוד בצוות? בבלוטות'? הכוח שלנו הוא בכימיה שבינינו, ובגיבוי שאני נותן לכולם.",
        },
        {
          roleTitle: "האסטרטג",
          scriptLine: "אין מה לדאוג. הרובוט יהיה אחלה מעצור לדלת. השיקול דעת והאחריות נשארים בידיים שלי.",
        },
        {
          roleTitle: "המנהיג",
          scriptLine: "שורה תחתונה: שיביאו צבא של רובוטים. שום מכונה לא תחליף את הנשמה של האנשים בחדר הזה.",
        },
      ],
    },
  ],
};

const LEVEL6_TEMPLATE: Level6UnityJson = {
  scenarios: [
    {
      headline: "המשימה: אתרו את 'רגע הקריסה'",
      correctImageName: "1",
      decoyImageNames: ["2", "3"],
    },
    {
      headline: "המשימה: תפסו את 'הפריצה הגדולה'",
      correctImageName: "9",
      decoyImageNames: ["10", "11"],
    },
  ],
};

function isLevel2(sceneName: string) {
  return sceneName === "Level2";
}

function isLevel4(sceneName: string) {
  return sceneName === "Level4";
}

function isLevel6(sceneName: string) {
  return sceneName === "Level6";
}

function cloneLevel2(template: Level2UnityJson): Level2UnityJson {
  return { questions: [...template.questions] };
}

function cloneLevel4(template: Level4UnityJson): Level4UnityJson {
  return {
    triviaItems: template.triviaItems.map((t) => ({
      questionText: t.questionText,
      answers: [...t.answers],
      correctIndex: t.correctIndex,
    })),
    protocolActs: template.protocolActs.map((a) => ({
      actName: a.actName,
      roles: a.roles.map((r) => ({ roleTitle: r.roleTitle, scriptLine: r.scriptLine })),
    })),
  };
}

function cloneLevel6(template: Level6UnityJson): Level6UnityJson {
  return {
    scenarios: template.scenarios.map((s) => ({
      headline: s.headline,
      correctImageName: s.correctImageName,
      decoyImageNames: [...s.decoyImageNames],
    })),
  };
}

export function getUnityJsonTemplate(sceneName: string): UnitySceneJsonTemplate | null {
  if (isLevel2(sceneName)) return cloneLevel2(LEVEL2_TEMPLATE);
  if (isLevel4(sceneName)) return cloneLevel4(LEVEL4_TEMPLATE);
  if (isLevel6(sceneName)) return cloneLevel6(LEVEL6_TEMPLATE);
  return null;
}

export function isLevel2Template(json: unknown): json is { questions: string[] } {
  if (!json || typeof json !== "object") return false;
  const questions = (json as { questions?: unknown }).questions;
  return Array.isArray(questions) && questions.every((q) => typeof q === "string");
}

export function isLevel4Template(json: unknown): json is Level4UnityJson {
  if (!json || typeof json !== "object") return false;
  const obj = json as Partial<Level4UnityJson>;

  const triviaOk =
    Array.isArray(obj.triviaItems) &&
    obj.triviaItems.every(
      (t) =>
        !!t &&
        typeof t === "object" &&
        typeof (t as any).questionText === "string" &&
        Array.isArray((t as any).answers) &&
        (t as any).answers.every((a: unknown) => typeof a === "string") &&
        typeof (t as any).correctIndex === "number"
    );

  const protocolOk =
    Array.isArray(obj.protocolActs) &&
    obj.protocolActs.every(
      (a) =>
        !!a &&
        typeof a === "object" &&
        typeof (a as any).actName === "string" &&
        Array.isArray((a as any).roles) &&
        (a as any).roles.every(
          (r: unknown) =>
            !!r &&
            typeof r === "object" &&
            typeof (r as any).roleTitle === "string" &&
            typeof (r as any).scriptLine === "string"
        )
    );

  return triviaOk && protocolOk;
}

export function isLevel6Template(json: unknown): json is Level6UnityJson {
  if (!json || typeof json !== "object") return false;
  const scenarios = (json as { scenarios?: unknown }).scenarios;
  if (!Array.isArray(scenarios)) return false;
  return scenarios.every(
    (s) =>
      !!s &&
      typeof s === "object" &&
      typeof (s as any).headline === "string" &&
      typeof (s as any).correctImageName === "string" &&
      Array.isArray((s as any).decoyImageNames) &&
      (s as any).decoyImageNames.every((n: unknown) => typeof n === "string")
  );
}
