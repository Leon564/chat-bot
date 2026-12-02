import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BotSetting, BotSettingSchema } from '../schemas/bot-setting.schema';
import { BotSettingsService } from './bot-settings.service';

/**
 * Global: los ajustes los leen servicios de casi todos los módulos
 * (música, chat, memoria, grafo) y tiene que ser UNA instancia, la que cargó
 * lo guardado en Mongo.
 */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: BotSetting.name, schema: BotSettingSchema }])],
  providers: [BotSettingsService],
  exports: [BotSettingsService],
})
export class BotSettingsModule {}
