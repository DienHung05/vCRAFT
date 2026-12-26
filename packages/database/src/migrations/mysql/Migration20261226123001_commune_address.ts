import { Migration } from '@mikro-orm/migrations';

/**
 * Districts were abolished on 1 July 2025, so workshop addresses and household stories say "xã Bát Tràng" in
 * place of "Bát Tràng, Gia Lâm". The Fox assistant is told to read the changed households again.
 */
export class Migration20261226123001_commune_address extends Migration {

  override name = 'Migration20261226123001_commune_address';

  override up(): void | Promise<void> {
    this.addSql('insert into `outbox_event` (`id`, `created_at`, `updated_at`, `version`, `type`, `payload`, `status`, `attempts`, `available_at`) select uuid(), utc_timestamp(3), utc_timestamp(3), 1, \'knowledge.changed\', json_object(\'sourceType\', \'HOUSEHOLD\', \'sourceId\', h.`id`), \'PENDING\', 0, utc_timestamp(3) from `household` h where replace(h.`history`, \', Bát Tràng, Gia Lâm\', \', xã Bát Tràng\') <> h.`history` or exists (select 1 from `workshop` w where w.`household_id` = h.`id` and replace(w.`address`, \', Bát Tràng, Gia Lâm\', \', xã Bát Tràng\') <> w.`address`);');
    this.addSql('update `workshop` set `address` = replace(`address`, \', Bát Tràng, Gia Lâm\', \', xã Bát Tràng\'), `updated_at` = utc_timestamp(3) where replace(`address`, \', Bát Tràng, Gia Lâm\', \', xã Bát Tràng\') <> `address`;');
    this.addSql('update `household` set `history` = replace(`history`, \', Bát Tràng, Gia Lâm\', \', xã Bát Tràng\'), `updated_at` = utc_timestamp(3) where replace(`history`, \', Bát Tràng, Gia Lâm\', \', xã Bát Tràng\') <> `history`;');
  }

  override down(): void | Promise<void> {
    // Data-only fix: nothing is undone, an address typed by hand cannot be told apart from a corrected one.
  }

}
