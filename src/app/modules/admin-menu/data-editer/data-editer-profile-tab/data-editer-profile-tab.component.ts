import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';

@Component({
  selector: 'app-data-editer-profile-tab',
  imports: [ReactiveFormsModule],
  templateUrl: './data-editer-profile-tab.component.html',
  styleUrl: './data-editer-profile-tab.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DataEditerProfileTabComponent {
  showValidation = input(false);
  firstNameControl = input.required<FormControl<string | null>>();
  lastNameControl = input.required<FormControl<string | null>>();
  ageControl = input.required<FormControl<number | null>>();
  emailControl = input.required<FormControl<string | null>>();
  phonenumberControl = input.required<FormControl<string | null>>();
  addressControl = input.required<FormControl<string | null>>();
  zipCodeControl = input.required<FormControl<number | null>>();
  townControl = input.required<FormControl<string | null>>();

  showError(control: AbstractControl): boolean {
    return control.invalid && (this.showValidation() || control.touched);
  }
}
