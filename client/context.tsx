import { createContext, useContext } from "react";
import type { PluginSidebarViewProps, WorkspaceRef } from "@getpaseo/plugin/client";
import type { SidebarSettings } from "../shared/settings";
import type { Palette } from "./look";
import type { AgentStateCount } from "../shared/agent-states";

export interface SidebarContextValue {
  readonly palette: Palette;
  readonly settings: SidebarSettings;
  saveSettings(patch: Partial<SidebarSettings>): void;
  toggleCollapsed(key: string): void;
  readonly navigation: PluginSidebarViewProps["navigation"];
  dismiss(): void;
  readonly activeWorkspaceKey: string | null;
  readonly hoverEnabled: boolean;
  readonly multiHost: boolean;
  readonly hostLabels: ReadonlyMap<string, string>;
  readonly labelNames: readonly string[];
  projectColorKey(hostId: string, projectId: string): string;
}

export const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const value = useContext(SidebarContext);
  if (!value) throw new Error("useSidebar must be used inside the relations sidebar view");
  return value;
}

/** Each workspace's own agent tabs, counted by state; kept apart so agent changes don't rebuild the sidebar's context. */
export const TabStatesContext = createContext<ReadonlyMap<string, readonly AgentStateCount[]>>(new Map());

export function useTabStates(workspaceKey: string): readonly AgentStateCount[] {
  return useContext(TabStatesContext).get(workspaceKey) ?? NO_TAB_STATES;
}

const NO_TAB_STATES: readonly AgentStateCount[] = [];

/** The sidebar's nesting, for the row menu: who is nested where, and the actions that change it. */
export interface NestingApi {
  /** Whether the row shows under a parent. */
  isNested(key: string): boolean;
  /** The workspaces this row may nest under, in sidebar order. */
  targetsOf(key: string): readonly WorkspaceRef[];
  /** The parent the row shows under now, if any. */
  parentOf(key: string): string | null;
  /** Whether an override differing from Paseo's own parent is stored, so restoring changes something. */
  canRestore(key: string): boolean;
  /** Nests the row under `parentKey`, or makes it a root for null. */
  setParent(key: string, parentKey: string | null): void;
  /** Drops the override, so the row follows the parent Paseo recorded. */
  restore(key: string): void;
}

export const NestingContext = createContext<NestingApi | null>(null);

export function useNesting(): NestingApi | null {
  return useContext(NestingContext);
}
