import { Global, Module } from '@nestjs/common';
import { ConsoleMailAdapter } from './console-mail.adapter';
import { MailPort } from './mail.port';
import { RoutedMailAdapter } from './smtp-mail.adapter';

@Global()
@Module({
  providers: [
    ConsoleMailAdapter,
    RoutedMailAdapter,
    { provide: MailPort, useExisting: RoutedMailAdapter },
  ],
  exports: [MailPort, ConsoleMailAdapter, RoutedMailAdapter],
})
export class MailModule {}
