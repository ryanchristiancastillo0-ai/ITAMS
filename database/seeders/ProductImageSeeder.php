<?php
declare(strict_types=1);

namespace Itams\Database\Seeders;

use Itams\Database\Contracts\SeederInterface;
use Itams\Database\Env;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Supplemental demo seeder: assigns realistic product photographs to ELIGIBLE seeded products.
 *
 * In this schema a row in `products` IS the product model, so the photograph is stored once per model and every
 * individual asset (assets.product_id) and supply balance (supply_balances.product_id) inherits it.
 *
 * Rules: only seeded demonstration records (id + name match database/seeders/data/products.json), only products whose
 * brand AND model identity actually match a supplied photograph, never overwrites an existing image_url, never creates
 * or duplicates products. Matching is deterministic, so re-running changes nothing. Refuses production.
 */
final class ProductImageSeeder implements SeederInterface
{
    /**
     * Supplied product photographs (development/demonstration references, stored as plain URL strings; never downloaded).
     * `match` is checked as a whole phrase against the normalised brand + product name + model number, so a photograph is
     * only used for the model it actually shows.
     */
    private const IMAGES = [
        // LAPTOPS
        [
            'brand' => 'Lenovo', 'match' => 'thinkpad e14',
            'url' => 'https://static01.galaxus.com/productimages/8/4/1/8/0/8/3/0/2/6/2/9/2/0/8/5/0/9/5/647e2dc5-9d6b-4673-9d51-447088a70db4_cropped.jpg_720.jpeg',
            'note' => 'ThinkPad E14 Gen 5 photograph',
        ],
        // DESKTOP COMPUTERS
        [
            'brand' => 'Lenovo', 'match' => 'thinkcentre m70s',
            'url' => 'https://p2-ofp.static.pub/fes/cms/2024/04/29/wp6n5muf8l50ez5n1ytzgsd67bvkdz787637.png?height=584&width=584',
            'note' => 'ThinkCentre M70s Gen 4 photograph',
        ],
        // MONITORS
        [
            'brand' => 'Dell', 'match' => 'p2422h',
            'url' => 'https://static01.galaxus.com/productimages/4/5/9/8/7/5/3/9/9/3/0/6/7/3/8/7/0/7/5/4bb17bbb-a17c-4be8-9b0f-350e4b834889_cropped.jpg_720.jpeg',
            'note' => 'Dell P2422H photograph',
        ],
        // PRINTERS
        [
            'brand' => 'Epson', 'match' => 'l3250',
            'url' => 'https://mediaserver.goepson.com/adaptivemedia/rendition?assetDescr=L3250-%281%29&clid=SAPDAM&id=3679c7960a7a7a1feea5c47e1ee23470f69c52b0&prclid=banner&prid=1200Wx1200H&vid=3679c7960a7a7a1feea5c47e1ee23470f69c52b0',
            'note' => 'Epson EcoTank L3250 photograph',
        ],
        // NETWORK DEVICES
        [
            'brand' => 'Ubiquiti', 'match' => 'unifi 6 lite',
            'url' => 'https://cdn.ecomm.ui.com/products/259686b4-ae75-411c-90bc-e4040e38ca56/8ddcf98f-1c0c-48da-87c3-7cf0447ff8bd.png',
            'note' => 'Ubiquiti UniFi 6 Lite photograph',
        ],
        [
            'brand' => 'MikroTik', 'match' => 'rb750gr3',
            'url' => 'https://cdn.mikrotik.com/web-assets/rb_images/1405_lg.webp',
            'note' => 'MikroTik hEX RB750Gr3 photograph',
        ],
        // KEYBOARDS
        [
            'brand' => 'Logitech', 'match' => 'k120',
            'url' => 'https://resource.logitech.com/w_544,h_466,ar_7:6,c_pad,q_auto,f_auto,dpr_1.0/d_transparent.gif/content/dam/logitech/en/products/keyboards/k120/gallery/k120-gallery-01-new.png',
            'note' => 'Logitech K120 photograph',
        ],
        // TONER CARTRIDGES
        [
            'brand' => 'HP', 'match' => '85a',
            'url' => 'https://static01.galaxus.com/productimages/6/2/5/0/8/5/5/4/3/2/0/1/4/1/9/5/7/3/9/019fef47-7bb2-73f9-bbf1-e838b0c762b5_720.jpeg',
            'note' => 'HP 85A (CE285AD) cartridge photograph',
        ],
    ];

    public function __construct(private readonly PDO $pdo, private readonly ?Env $env = null)
    {
    }

    public function name(): string
    {
        return 'ProductImageSeeder';
    }

    /** @return array{product_images:int} */
    public function run(): array
    {
        $appEnv = $this->env?->get('APP_ENV', 'production') ?? (getenv('APP_ENV') ?: 'production');
        if ($appEnv === 'production') {
            throw new RuntimeException('Refusing to assign demo product images while APP_ENV=production.');
        }
        if (!$this->hasImageColumn()) {
            throw new RuntimeException('products.image_url does not exist. Run "php bin/migrate.php" first.');
        }

        $seedRows = json_decode((string) file_get_contents(BASE_PATH . '/database/seeders/data/products.json'), true, 512, JSON_THROW_ON_ERROR);
        $seedNames = [];
        foreach ($seedRows as $row) {
            if (is_array($row) && isset($row['id'], $row['name'])) {
                $seedNames[(string) $row['id']] = self::normalise((string) $row['name']);
            }
        }

        $products = $this->pdo->query(
            'SELECT id, name, brand, model_number, image_url FROM products ORDER BY id'
        )->fetchAll(PDO::FETCH_ASSOC);
        $discovered = count($products);

        $eligible = 0;
        $preserved = 0;
        $assigned = 0;
        $noPhotograph = 0;
        $skipped = 0;
        $errors = 0;
        $matched = [];
        $update = $this->pdo->prepare("UPDATE products SET image_url = ? WHERE id = ? AND (image_url IS NULL OR TRIM(image_url) = '')");

        foreach ($products as $row) {
            $id = (string) $row['id'];
            $isDemoRecord = isset($seedNames[$id]) && $seedNames[$id] === self::normalise((string) $row['name']);
            if (!$isDemoRecord) {
                $skipped++;
                continue;
            }
            $eligible++;
            if (trim((string) ($row['image_url'] ?? '')) !== '') {
                $preserved++;
                continue;
            }
            $image = $this->match((string) ($row['brand'] ?? ''), (string) $row['name'], (string) ($row['model_number'] ?? ''));
            if ($image === null) {
                // No exact photograph was supplied: the UI shows the local category illustration instead.
                $noPhotograph++;
                continue;
            }
            try {
                $update->execute([$image['url'], $id]);
                if ($update->rowCount() === 1) {
                    $assigned++;
                    $matched[] = $id . ' · ' . $row['name'] . ' (' . $image['note'] . ')';
                } else {
                    // Another process filled it in the meantime; re-read to classify honestly.
                    $check = $this->pdo->prepare('SELECT image_url FROM products WHERE id = ?');
                    $check->execute([$id]);
                    if (trim((string) $check->fetchColumn()) !== '') {
                        $preserved++;
                    } else {
                        $skipped++;
                    }
                }
            } catch (Throwable $e) {
                $errors++;
            }
        }

        $lines = [
            'ProductImageSeeder summary:',
            '  Products discovered: ' . $discovered,
            '  Eligible demo records: ' . $eligible,
            '  Existing images preserved: ' . $preserved,
            '  Photographs assigned: ' . $assigned,
            '  No supplied photograph (category illustration used): ' . $noPhotograph,
            '  Records skipped: ' . $skipped,
            '  Errors encountered: ' . $errors,
        ];
        foreach ($matched as $line) {
            $lines[] = '    matched ' . $line;
        }
        foreach ($lines as $line) {
            echo $line . PHP_EOL;
        }
        return ['product_images' => $assigned];
    }

    private function hasImageColumn(): bool
    {
        try {
            // Portable probe (MySQL and SQLite): fails only when the additive migration has not been run.
            $this->pdo->query('SELECT image_url FROM products LIMIT 1')->fetchColumn();
            return true;
        } catch (Throwable $e) {
            return false;
        }
    }

    /** @return array{url:string,note:string}|null */
    private function match(string $brand, string $name, string $modelNumber): ?array
    {
        $brandKey = self::normalise($brand);
        $haystack = ' ' . self::normalise($name . ' ' . $modelNumber) . ' ';
        foreach (self::IMAGES as $image) {
            if (self::normalise($image['brand']) !== $brandKey) {
                continue;
            }
            $needle = ' ' . self::normalise($image['match']) . ' ';
            if (str_contains($haystack, $needle)) {
                return ['url' => $image['url'], 'note' => $image['note']];
            }
        }
        return null;
    }

    /** Lowercase, punctuation collapsed to single spaces: "MikroTik hEX-RB750Gr3" => "mikrotik hex rb750gr3". */
    private static function normalise(string $value): string
    {
        $value = strtolower(trim($value));
        $value = preg_replace('/[^a-z0-9]+/', ' ', $value) ?? '';
        return trim(preg_replace('/\s+/', ' ', $value) ?? '');
    }
}
