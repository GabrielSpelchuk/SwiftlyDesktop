import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/**
 * Реєстрація покупця за посиланням магазину.
 *
 * Тут свідомо немає ролі чи storeId: сервер бере їх із перевіреного
 * storefront-посилання. Клієнт не може обрати інший магазин або роль.
 */
export class CreateCustomerDto {
  @IsString({ message: 'Вкажіть ім’я' })
  @MinLength(3, { message: 'Ім’я має містити щонайменше 3 символи' })
  @MaxLength(100, { message: 'Ім’я занадто довге' })
  name!: string;

  @IsEmail({}, { message: 'Некоректний email' })
  email!: string;

  @IsString()
  @MinLength(6, { message: 'Пароль має містити щонайменше 6 символів' })
  @MaxLength(100)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}
