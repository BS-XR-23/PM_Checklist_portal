"use client";

import { createContext, useContext } from "react";

/**
 * Whether the viewer sees deal values (presales.money: Sees money or
 * Presales & clients). Without it the server sends deals with their values
 * taken out, and the board and table leave the value out.
 */
export const DealValuesContext = createContext(true);

export const useDealValues = () => useContext(DealValuesContext);
