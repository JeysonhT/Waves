import { Component, input, output } from "@angular/core";
import { DotMatrixComponent } from "../dot-matrix/dot-matrix.component";

@Component({
  selector: "app-welcome-screen",
  imports: [DotMatrixComponent],
  templateUrl: "./welcome-screen.component.html",
})
export class WelcomeScreenComponent {
  readonly scanning = input(false);
  readonly chooseFolder = output<void>();
}
