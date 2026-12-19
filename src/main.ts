import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { createValidationPipe } from './common/pipes/validation.pipe.config';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { LoggerInterceptor } from './common/interceptors/logger.interceptor';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Behind Nginx/Altare edge: trust one proxy hop so req.ip (and the
  // Throttler rate limit) uses the real client address, not 127.0.0.1.
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
  app.set('trust proxy', Number.isFinite(trustProxyHops) ? trustProxyHops : 1);

  // ── Injected by @averildwi/nest-common ──
  // "*" must be reflected per-request: the cors package treats a list as a
  // literal allow-list, so ["*"] would reject every real origin.
  const allowedOrigins = (process.env.FRONTEND_URL ?? '*')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const allowAnyOrigin =
    allowedOrigins.length === 0 || allowedOrigins.includes('*');
  app.enableCors({
    origin: allowAnyOrigin ? true : allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalInterceptors(
    new LoggerInterceptor(),
    new TransformInterceptor(),
  );
  app.useGlobalFilters(
    new GlobalExceptionFilter(),
    new PrismaExceptionFilter(),
  );

  // Swagger is handy for demos but exposes the whole API surface, so it can
  // be turned off with SWAGGER_ENABLED=false.
  const swaggerSetting = (process.env.SWAGGER_ENABLED ?? '')
    .trim()
    .toLowerCase();
  const swaggerEnabled = swaggerSetting === '' || swaggerSetting === 'true';

  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('KelasKu')
      .setDescription('API documentation')
      .setVersion('1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Enter the JWT token from the login response',
        },
        'access-token',
      )
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
