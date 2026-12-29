export class Email {
  private constructor(private readonly value: string) {}

  public static create(email: string): Email {
    if (!email || !/^[\w-.]+@([\w-]+\.)+[\w-]{2,63}$/.test(email)) {
      throw new Error('Invalid email format');
    }
    return new Email(email);
  }

  public getValue(): string {
    return this.value;
  }
}
