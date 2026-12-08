import "styled-components";
import { Theme } from "@pretorianx/mailduck-design-system";

declare module "styled-components" {
  // styled-components only accepts an interface in this module slot.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  export interface DefaultTheme extends Theme {}
}
