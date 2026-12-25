<?php
/** Analytics & Forecasting: workspace shell. Tabs, summary and charts are rendered by public/assets/js/pages/shared/analytics/asset-reports.js from real API data. */
?>
<div class="analytics-page" data-analytics-root>
    <section class="panel ana-head" aria-label="Analytics workspace controls">
        <div class="ana-head__top">
            <div class="ana-head__lead">
                <p class="ana-eyebrow"><i class="bi bi-activity" aria-hidden="true"></i> <?= \Auth::can('finance.view') ? 'Management &amp; operations intelligence' : 'Operations intelligence' ?></p>
                <h2 class="ana-head__title">Analytics &amp; Forecasting</h2>
                <p class="ana-head__context"><?= \Auth::can('finance.view') ? 'Operational, maintenance, and financial signals calculated from recorded ITAMS transactions.' : 'Inventory, demand, maintenance and replenishment signals calculated from recorded ITAMS transactions.' ?></p>
                <p class="ana-head__meta"><i class="bi bi-clock-history" aria-hidden="true"></i><span data-analytics-updated>Loading latest figures…</span></p>
            </div>
            <div class="ana-head__actions">
                <button type="button" class="btn btn-light btn-sm" data-action="refresh" title="Reload the current view">
                    <i class="bi bi-arrow-clockwise" aria-hidden="true" data-refresh-icon></i><span>Refresh</span>
                </button>
                <div class="dropdown">
                    <button type="button" class="btn btn-primary btn-sm ana-export-toggle" id="ana-export-btn" data-bs-toggle="dropdown" aria-expanded="false" data-export-toggle>
                        <i class="bi bi-download" aria-hidden="true"></i><span data-export-label>Export</span><i class="bi bi-chevron-down ana-caret" aria-hidden="true"></i>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end ana-export-menu" aria-labelledby="ana-export-btn">
                        <li><h6 class="dropdown-header">Export current view</h6></li>
                        <li>
                            <button type="button" class="dropdown-item ana-export-item" data-action="export" data-export-format="csv">
                                <i class="bi bi-filetype-csv ana-export-item__icon" aria-hidden="true"></i>
                                <span class="ana-export-item__text">
                                    <span class="ana-export-item__title">CSV file</span>
                                    <span class="ana-export-item__sub">UTF-8 spreadsheet rows (.csv)</span>
                                </span>
                            </button>
                        </li>
                        <li>
                            <button type="button" class="dropdown-item ana-export-item" data-action="export" data-export-format="xlsx">
                                <i class="bi bi-filetype-xlsx ana-export-item__icon" aria-hidden="true"></i>
                                <span class="ana-export-item__text">
                                    <span class="ana-export-item__title">Excel workbook</span>
                                    <span class="ana-export-item__sub">Formatted multi-sheet workbook (.xlsx)</span>
                                </span>
                            </button>
                        </li>
                        <li><hr class="dropdown-divider"></li>
                        <li><p class="dropdown-header ana-export-note mb-0">Recalculated on the server with the active filters and permissions.</p></li>
                    </ul>
                </div>
            </div>
        </div>

        <div class="ana-head__filters">
            <div class="ana-presets" role="group" aria-label="Quick date ranges">
                <button type="button" class="ana-preset" data-range-preset="30" aria-pressed="false">30 days</button>
                <button type="button" class="ana-preset is-active" data-range-preset="90" aria-pressed="true">90 days</button>
                <button type="button" class="ana-preset" data-range-preset="180" aria-pressed="false">6 months</button>
                <button type="button" class="ana-preset" data-range-preset="365" aria-pressed="false">12 months</button>
            </div>
            <div class="ana-dates">
                <label class="ana-field">
                    <span class="ana-field__label">Start date</span>
                    <input type="date" class="form-control form-control-sm" data-filter="start" aria-label="Start date">
                </label>
                <label class="ana-field">
                    <span class="ana-field__label">End date</span>
                    <input type="date" class="form-control form-control-sm" data-filter="end" aria-label="End date">
                </label>
            </div>
            <div class="ana-filters__end">
                <button type="button" class="btn btn-light btn-sm ana-more" data-action="toggle-filters" aria-expanded="false" aria-controls="ana-advanced-filters">
                    <i class="bi bi-sliders" aria-hidden="true"></i><span>Advanced filters</span><span class="ana-filter-count" data-filter-count hidden></span>
                </button>
                <button type="button" class="ana-linkbtn" data-action="reset-filters">Reset</button>
            </div>
        </div>
        <div class="ana-filters__advanced" id="ana-advanced-filters" data-advanced-filters hidden>
            <label class="ana-field">
                <span class="ana-field__label">Product</span>
                <select class="form-select form-select-sm" data-filter="product_id">
                    <option value="">Default / top product</option>
                </select>
            </label>
            <label class="ana-field">
                <span class="ana-field__label">Forecast horizon</span>
                <select class="form-select form-select-sm" data-filter="horizon">
                    <option value="7">Next 7 days</option>
                    <option value="30" selected>Next 30 days</option>
                    <option value="60">Next 60 days</option>
                    <option value="90">Next 90 days</option>
                    <option value="180">Next 6 months</option>
                    <option value="365">Next 12 months</option>
                </select>
            </label>
            <p class="ana-filters__hint">Product and horizon scope forecasting and replenishment calculations; the date range applies to every tab and every export.</p>
        </div>
    </section>

    <div class="ana-tabs" role="tablist" aria-label="Analytics sections">
        <button type="button" class="ana-tab is-active" role="tab" id="ana-tab-overview" aria-controls="ana-panel-overview" aria-selected="true" data-tab="overview">
            <i class="bi bi-grid-1x2" aria-hidden="true"></i><span>Overview</span>
        </button>
        <button type="button" class="ana-tab" role="tab" id="ana-tab-inventory" aria-controls="ana-panel-inventory" aria-selected="false" tabindex="-1" data-tab="inventory">
            <i class="bi bi-box-seam" aria-hidden="true"></i><span>Inventory</span>
        </button>
        <button type="button" class="ana-tab" role="tab" id="ana-tab-demand" aria-controls="ana-panel-demand" aria-selected="false" tabindex="-1" data-tab="demand">
            <i class="bi bi-graph-up-arrow" aria-hidden="true"></i><span>Demand Forecasting</span>
        </button>
        <button type="button" class="ana-tab" role="tab" id="ana-tab-maintenance" aria-controls="ana-panel-maintenance" aria-selected="false" tabindex="-1" data-tab="maintenance">
            <i class="bi bi-wrench-adjustable" aria-hidden="true"></i><span>Repairs &amp; Maintenance</span>
        </button>
        <button type="button" class="ana-tab" role="tab" id="ana-tab-reorder" aria-controls="ana-panel-reorder" aria-selected="false" tabindex="-1" data-tab="reorder">
            <i class="bi bi-arrow-repeat" aria-hidden="true"></i><span>Reorder Recommendations</span>
        </button>
        <?php if (\Auth::can('finance.view')): ?>
        <button type="button" class="ana-tab" role="tab" id="ana-tab-financial" aria-controls="ana-panel-financial" aria-selected="false" tabindex="-1" data-tab="financial">
            <i class="bi bi-cash-stack" aria-hidden="true"></i><span>Financial Analytics</span>
        </button>
        <?php endif; ?>
        <button type="button" class="ana-tab" role="tab" id="ana-tab-insights" aria-controls="ana-panel-insights" aria-selected="false" tabindex="-1" data-tab="insights">
            <i class="bi bi-lightbulb" aria-hidden="true"></i><span>Insights</span>
        </button>
    </div>

    <div class="ana-tab-panels">
        <section class="ana-panel-host" id="ana-panel-overview" role="tabpanel" aria-labelledby="ana-tab-overview" data-tab-panel="overview" tabindex="0"></section>
        <section class="ana-panel-host" id="ana-panel-inventory" role="tabpanel" aria-labelledby="ana-tab-inventory" data-tab-panel="inventory" tabindex="0" hidden></section>
        <section class="ana-panel-host" id="ana-panel-demand" role="tabpanel" aria-labelledby="ana-tab-demand" data-tab-panel="demand" tabindex="0" hidden></section>
        <section class="ana-panel-host" id="ana-panel-maintenance" role="tabpanel" aria-labelledby="ana-tab-maintenance" data-tab-panel="maintenance" tabindex="0" hidden></section>
        <section class="ana-panel-host" id="ana-panel-reorder" role="tabpanel" aria-labelledby="ana-tab-reorder" data-tab-panel="reorder" tabindex="0" hidden></section>
        <?php if (\Auth::can('finance.view')): ?>
        <section class="ana-panel-host" id="ana-panel-financial" role="tabpanel" aria-labelledby="ana-tab-financial" data-tab-panel="financial" tabindex="0" hidden></section>
        <?php endif; ?>
        <section class="ana-panel-host" id="ana-panel-insights" role="tabpanel" aria-labelledby="ana-tab-insights" data-tab-panel="insights" tabindex="0" hidden></section>
    </div>

    <p class="visually-hidden" data-analytics-status role="status" aria-live="polite"></p>
</div>
