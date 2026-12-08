import "styled-components";
import { Theme } from "@pretorianx/mailduck-design-system";

declare module "styled-components" {
  export interface DefaultTheme extends Theme {}
}
