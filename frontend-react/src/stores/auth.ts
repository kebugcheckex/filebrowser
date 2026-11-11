import { create } from "zustand";

interface AuthState {
  user: IUser | null;
  jwt: string;
  logoutTimer: number | null;
  setUser: (user: IUser | null) => void;
  updateUser: (user: Partial<IUser>) => void;
  clearUser: () => void;
  setLogoutTimer: (logoutTimer: number | null) => void;
}

const initialState = {
  user: null,
  jwt: "",
  logoutTimer: null,
};

// The React counterpart of frontend/src/stores/auth.ts. It is a plain Zustand
// store, so the API client and utils/auth.ts read and write it through
// useAuthStore.getState() outside components.
export const useAuthStore = create<AuthState>()((set) => ({
  ...initialState,
  setUser: (user) => set({ user }),
  updateUser: (user) =>
    set((state) => ({
      user: { ...state.user, ...structuredClone(user) } as IUser,
    })),
  clearUser: () => set(initialState),
  setLogoutTimer: (logoutTimer) => set({ logoutTimer }),
}));

export const selectIsLoggedIn = (state: AuthState) => state.user !== null;
