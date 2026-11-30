export { AppFrame, useSystemDark, useThemeMode, type AppFrameProps } from './AppFrame';
export { Backstage, type BackstageEntry, type BackstageProps } from './Backstage';
export { CommandRegistry, formatShortcut, isTypingTarget, matchesShortcut, normalizeText, parseShortcut, type CommandDef } from './commands';
export { useCommandState, useCore } from './context';
export { coreCommands, SETTING_LOCALE, SETTING_RIBBON_COLLAPSED, SETTING_THEME } from './core-commands';
export { Icon, registerIcon, type IconComponent } from './icons';
export { getLocale, registerMessages, setLocale, setMessageScope, t, useLocale, type Locale } from './i18n';
export { assignKeytips, typeKeytip, type KeytipState } from './keytips';
export {
  layoutGroup,
  type ButtonItem,
  type Column,
  type CustomItem,
  type DropdownItem,
  type MenuEntry,
  type RibbonGroup,
  type RibbonItem,
  type RibbonTab,
} from './ribbon-model';
export { SettingsStore, settings, useSetting, type KeyValueBackend } from './settings';
export { clampZoom, StatusBar, ZoomControl, type ZoomState } from './StatusBar';
export { brandRamp, contrastRatio, fluentTheme, MODULE_ACCENTS, readableOn, normalizeThemePreference, resolveTheme, THEME_PREFERENCES, zoneColors, type ThemeMode, type ThemePreference, type ZoneColors } from './theme';
export { RibbonItemView } from './Ribbon';
export { setWindowHost, useWindowHost, type WindowHost } from './window-host';
export { SURFACES, surfaceAccent, surfaceCss, surfaceTheme, type Surface } from './surfaces';
