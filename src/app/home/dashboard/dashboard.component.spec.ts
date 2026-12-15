/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';

import { DashboardComponent } from './dashboard.component';
import { PortfolioDashboardComponent } from './portfolio-dashboard/portfolio-dashboard.component';

@Component({ selector: 'mifosx-portfolio-dashboard', standalone: true, template: '' })
class PortfolioStubComponent {
  @Input() offices: any[];
  @Input() products: any[];
}

describe('DashboardComponent', () => {
  let fixture: ComponentFixture<DashboardComponent>;
  const offices = [{ id: 1, name: 'Head Office', hierarchy: '.' }];
  const products = [{ id: 3, name: 'Turno Vivriti' }];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { data: of({ offices, products }) } }
      ]
    })
      .overrideComponent(DashboardComponent, {
        remove: { imports: [PortfolioDashboardComponent] },
        add: { imports: [PortfolioStubComponent] }
      })
      .compileComponents();
    fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
  });

  it('shows only the portfolio view, without tabs', () => {
    expect(fixture.nativeElement.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('mifosx-analytics-dashboard')).toBeNull();
    expect(fixture.nativeElement.querySelector('mifosx-operations-dashboard')).toBeNull();
    expect(fixture.nativeElement.querySelector('mifosx-origination-dashboard')).toBeNull();
  });

  it('passes the resolved offices and products to the portfolio view', () => {
    const portfolio = fixture.debugElement.children[0].children[0].componentInstance as PortfolioStubComponent;
    expect(portfolio.offices).toEqual(offices);
    expect(portfolio.products).toEqual(products);
  });
});
