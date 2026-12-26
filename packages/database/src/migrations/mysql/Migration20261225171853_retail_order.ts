import { Migration } from '@mikro-orm/migrations';

/**
 * ADR-0030: retail orders from the cart. New tables only: `retail_order` (one checkout), `retail_parcel` (one
 * per household), `retail_order_item` and `retail_payment` (one row per attempt to pay online).
 */
export class Migration20261225171853_retail_order extends Migration {

  override name = 'Migration20261225171853_retail_order';

  override up(): void | Promise<void> {
    this.addSql(`create table \`retail_order\` (\`id\` varchar(36) not null, \`created_at\` datetime(3) not null, \`updated_at\` datetime(3) not null, \`version\` int not null default 1, \`code\` varchar(20) not null, \`access_key_hash\` varchar(64) not null, \`buyer_id\` varchar(36) null, \`status\` varchar(20) not null, \`method\` varchar(20) not null, \`total_vnd\` bigint not null, \`contact_name\` varchar(120) not null, \`contact_phone\` varchar(20) not null, \`contact_email\` varchar(254) null, \`address_line\` varchar(200) not null, \`ward\` varchar(100) not null, \`province\` varchar(100) not null, \`note\` varchar(500) null, \`locale\` varchar(5) not null default 'vi', \`consent_policy_version\` varchar(20) not null, \`expires_at\` datetime(3) null, \`placed_at\` datetime(3) null, \`cancelled_at\` datetime(3) null, \`cancel_reason\` varchar(500) null, primary key (\`id\`)) default character set utf8mb4 engine = InnoDB;`);
    this.addSql(`alter table \`retail_order\` add index \`retail_order_created_at_index\` (\`created_at\`);`);
    this.addSql(`alter table \`retail_order\` add index \`retail_order_contact_phone_status_index\` (\`contact_phone\`, \`status\`);`);
    this.addSql(`alter table \`retail_order\` add index \`retail_order_status_expires_at_index\` (\`status\`, \`expires_at\`);`);
    this.addSql(`alter table \`retail_order\` add index \`retail_order_buyer_id_created_at_index\` (\`buyer_id\`, \`created_at\`);`);
    this.addSql(`alter table \`retail_order\` add unique \`retail_order_access_key_hash_unique\` (\`access_key_hash\`);`);
    this.addSql(`alter table \`retail_order\` add unique \`retail_order_code_unique\` (\`code\`);`);

    this.addSql(`create table \`retail_parcel\` (\`id\` varchar(36) not null, \`created_at\` datetime(3) not null, \`updated_at\` datetime(3) not null, \`version\` int not null default 1, \`order_id\` varchar(36) not null, \`household_id\` varchar(36) not null, \`status\` varchar(20) not null default 'NEW', \`subtotal_vnd\` bigint not null, \`shipping_note\` varchar(300) null, \`accepted_at\` datetime(3) null, \`shipped_at\` datetime(3) null, \`delivered_at\` datetime(3) null, \`cancelled_at\` datetime(3) null, \`cancel_reason\` varchar(500) null, primary key (\`id\`)) default character set utf8mb4 engine = InnoDB;`);
    this.addSql(`alter table \`retail_parcel\` add index \`retail_parcel_order_id_index\` (\`order_id\`);`);
    this.addSql(`alter table \`retail_parcel\` add index \`retail_parcel_household_id_index\` (\`household_id\`);`);
    this.addSql(`alter table \`retail_parcel\` add index \`retail_parcel_household_id_status_created_at_index\` (\`household_id\`, \`status\`, \`created_at\`);`);
    this.addSql(`alter table \`retail_parcel\` add unique \`retail_parcel_order_id_household_id_unique\` (\`order_id\`, \`household_id\`);`);

    this.addSql(`create table \`retail_order_item\` (\`id\` varchar(36) not null, \`created_at\` datetime(3) not null, \`updated_at\` datetime(3) not null, \`version\` int not null default 1, \`parcel_id\` varchar(36) not null, \`product_id\` varchar(36) not null, \`name\` varchar(200) not null, \`name_en\` varchar(200) null, \`unit_price_vnd\` bigint not null, \`quantity\` int not null, primary key (\`id\`)) default character set utf8mb4 engine = InnoDB;`);
    this.addSql(`alter table \`retail_order_item\` add index \`retail_order_item_product_id_index\` (\`product_id\`);`);
    this.addSql(`alter table \`retail_order_item\` add index \`retail_order_item_parcel_id_index\` (\`parcel_id\`);`);

    this.addSql(`create table \`retail_payment\` (\`id\` varchar(36) not null, \`created_at\` datetime(3) not null, \`updated_at\` datetime(3) not null, \`version\` int not null default 1, \`order_id\` varchar(36) not null, \`method\` varchar(20) not null, \`provider\` varchar(20) not null, \`amount_vnd\` bigint not null, \`reference_code\` varchar(40) not null, \`provider_txn_id\` varchar(100) null, \`status\` varchar(20) not null default 'PENDING', \`expires_at\` datetime(3) not null, \`paid_at\` datetime(3) null, \`raw_last_event\` json null, \`checkout\` json null, \`refund_due_vnd\` bigint not null default '0', \`refunded_vnd\` bigint not null default '0', \`refunded_at\` datetime(3) null, \`refunded_by\` varchar(36) null, \`refund_note\` varchar(500) null, primary key (\`id\`)) default character set utf8mb4 engine = InnoDB;`);
    this.addSql(`alter table \`retail_payment\` add index \`retail_payment_order_id_index\` (\`order_id\`);`);
    this.addSql(`alter table \`retail_payment\` add index \`retail_payment_status_created_at_index\` (\`status\`, \`created_at\`);`);
    this.addSql(`alter table \`retail_payment\` add index \`retail_payment_order_id_status_index\` (\`order_id\`, \`status\`);`);
    this.addSql(`alter table \`retail_payment\` add unique \`retail_payment_provider_provider_txn_id_unique\` (\`provider\`, \`provider_txn_id\`);`);
    this.addSql(`alter table \`retail_payment\` add unique \`retail_payment_reference_code_unique\` (\`reference_code\`);`);

    this.addSql(`alter table \`retail_parcel\` add constraint \`retail_parcel_order_id_foreign\` foreign key (\`order_id\`) references \`retail_order\` (\`id\`) on delete cascade;`);
    this.addSql(`alter table \`retail_parcel\` add constraint \`retail_parcel_household_id_foreign\` foreign key (\`household_id\`) references \`household\` (\`id\`);`);

    this.addSql(`alter table \`retail_order_item\` add constraint \`retail_order_item_parcel_id_foreign\` foreign key (\`parcel_id\`) references \`retail_parcel\` (\`id\`) on delete cascade;`);
    this.addSql(`alter table \`retail_order_item\` add constraint \`retail_order_item_product_id_foreign\` foreign key (\`product_id\`) references \`product\` (\`id\`);`);

    this.addSql(`alter table \`retail_payment\` add constraint \`retail_payment_order_id_foreign\` foreign key (\`order_id\`) references \`retail_order\` (\`id\`) on delete cascade;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table \`retail_parcel\` drop foreign key \`retail_parcel_order_id_foreign\`;`);
    this.addSql(`alter table \`retail_payment\` drop foreign key \`retail_payment_order_id_foreign\`;`);
    this.addSql(`alter table \`retail_order_item\` drop foreign key \`retail_order_item_parcel_id_foreign\`;`);

    this.addSql(`drop table if exists \`retail_order\`;`);
    this.addSql(`drop table if exists \`retail_parcel\`;`);
    this.addSql(`drop table if exists \`retail_order_item\`;`);
    this.addSql(`drop table if exists \`retail_payment\`;`);
  }

}
