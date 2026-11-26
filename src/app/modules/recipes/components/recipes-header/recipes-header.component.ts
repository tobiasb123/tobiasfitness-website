import { Component, input } from '@angular/core';

@Component({
  selector: 'app-recipes-header',
  templateUrl: './recipes-header.component.html',
  styleUrl: './recipes-header.component.scss',
})
export class RecipesHeaderComponent {
  isAdmin = input(false);
}
