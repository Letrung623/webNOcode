import type { Assets } from './ports';
import * as g from '../generated/assets';

export const shippedAssets: Assets = {
  promptCreateUi: g.promptCreateUi,
  promptSpec: g.promptSpec,
  siteBaseCss: g.siteBaseCss,
  siteHanhViJs: g.siteHanhViJs,
  builtinParts: g.builtinParts,
};
export const schemaSql = g.schemaSql;
