"use client";

import { createContext } from "react";

export type AdminTheme = "light" | "default" | "dark";

export const AdminThemeContext = createContext<AdminTheme>("default");
