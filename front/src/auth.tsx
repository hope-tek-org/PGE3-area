const KEY = "token";

export const auth = {
  isAuthenticated: () => localStorage.getItem(KEY) !== null,
  login: (token: string) => localStorage.setItem(KEY, token),
  logout: () => localStorage.removeItem(KEY),
};
