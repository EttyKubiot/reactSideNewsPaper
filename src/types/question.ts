export interface Question {
  id: string;
  text: string;
  sceneName?: string;
  difficulty?: "easy" | "medium" | "hard";
  category?: string;
  image?: string;
  audio?: string;
  video?: string;
  hint?: string;
  preText?: string;
  postText?: string;
  uploads?: Upload[];
  stage?: number;
  isPredefined?: boolean;
  voteStart?: number;
  voteEnd?: number;
  feedbackVideos?: Upload[];
  questionsInVideo?: QuestionInVideo[];
  subQuestions?: string[];
 
}

export interface QuestionInVideo {
  start: number;
  end: number;
  correctClick: string;
  score: number;
  text?: string;

   jumpToLeaderboard?: boolean;
  jumpToWinners?: boolean;
}

export interface Upload {
  id: string;
  name: string;
  type: "audio" | "image" | "text" | "video" | "feedback";
  path: string;
  size: number;
  uploadedAt: string;
  jumpToLeaderboard?: boolean;
  jumpToWinners?: boolean;

}


export interface UploadsState {

  games: string[],
  currentGame: string | null,
  files: {
    audio: Upload[];
    image: Upload[];
    text: Upload[];
    video: Upload[];
    feedback: Upload[]; // קבצי פידבק
  };
}