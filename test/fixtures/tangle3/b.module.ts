import { Module } from '@nestjs/common';
import { CModule } from './c.module';

@Module({ imports: [CModule] })
export class BModule {}
