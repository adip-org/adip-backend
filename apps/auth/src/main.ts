import { bootstrapService } from '@app/common';
import { AuthModule } from './auth.module';

void bootstrapService(AuthModule, { name: 'auth', defaultPort: 3001 });
