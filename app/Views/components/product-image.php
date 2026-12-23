<?php
/**
 * Reusable product image component (use the renderProductImage() helper or include this partial via View::component()).
 *
 * @var ?string $url      Stored photograph URL (null/empty/invalid => local category illustration)
 * @var ?string $name     Product name (accessible label and fallback hints)
 * @var ?string $category Product category name (selects the local illustration)
 * @var ?string $type     Optional specification hint (e.g. "Managed switch", "Access point")
 * @var string  $size     xs | sm | md | lg | xl | 2xl | detail
 * @var string  $class    Optional extra CSS class
 * @var bool    $eager    True for above-the-fold images (details page hero image)
 */
echo product_image_html(
    $url ?? null,
    $name ?? '',
    $category ?? '',
    $size ?? 'md',
    $class ?? '',
    !empty($eager),
    $type ?? ''
);
