// cladoscope/ui: the self-hosting interface. Options as a tree for Cladoscopes to show and
// change, and templates for controls made of them.
export { bindOptions, optionDefaults, optionsHierarchy, optionEntries, optionsTree, pruneSettings, readOptions } from './options.js';
export type { Configurable, OptionControl, OptionNode, OptionValue, OptionsBinding, SpecChoice } from './options.js';
export { Specs, bindSpec } from './specs.js';
export type { Spec, SpecBinding, SpecBindingOptions } from './specs.js';
export { dial, navList, optionLabel, popOut } from './templates.js';
export type { Dial, DialOptions, PopOut, PopOutOptions } from './templates.js';
export { Page } from './page.js';
export type { PageView } from './page.js';
export { paneSpecs, panes, titleSize } from './panes.js';
export type { HtmlElement, Pane, PaneNode, Panes, PanesOptions, PanesChangeEvent, PaneView, SizeHint, ViewElement } from './panes.js';
export { floatingFrame, grip } from './frame.js';
export type { Frame, FrameOpenOptions, FrameOptions, GripOptions } from './frame.js';
