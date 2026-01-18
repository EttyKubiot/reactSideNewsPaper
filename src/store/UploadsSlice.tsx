import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { Upload, UploadsState } from "../types/question";




const initialState: UploadsState = {
  games: [], // רשימת משחקים התחלתית
  currentGame: "",
  files: {
    audio: [],
    image: [],
    text: [],
    video: [],
     feedback: [], 
  },
};


const uploadsSlice = createSlice({
  name: "uploads",
  initialState,
  reducers: {
    addGame: (state, action: PayloadAction<string>) => {
      if (!state.games.includes(action.payload)) {
        state.games.push(action.payload);
      }
    },
    setGames: (state, action: PayloadAction<string[]>) => {
  state.games = action.payload;
},
    setCurrentGame: (state, action: PayloadAction<string>) => {
      state.currentGame = action.payload;
    },
    addUpload: (state, action: PayloadAction<Upload>) => {
      const { type } = action.payload;
      state.files[type].push(action.payload);
    },
    removeUpload: (state, action: PayloadAction<{ id: string; type: "audio" | "image" | "text" | "video" }>) => {
      const { id, type } = action.payload;
      state.files[type] = state.files[type].filter(file => file.id !== id);
    },
    clearUploads: (state) => {
      state.files = { audio: [], image: [], text: [], video: [], feedback: [] }; // לנקות את כל הקבצים
    },
  },
});

export const { addUpload, removeUpload, clearUploads, setCurrentGame, addGame, setGames  } = uploadsSlice.actions;
export default uploadsSlice.reducer;
