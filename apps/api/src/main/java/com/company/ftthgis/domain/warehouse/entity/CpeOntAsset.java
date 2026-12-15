package com.company.ftthgis.domain.warehouse.entity;

import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "cpe_ont_assets")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class CpeOntAsset extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "item_id")
    private WarehouseItem item;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "customer_id")
    private Customer customer;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "subscription_id")
    private SubscriberSubscription subscription;

    @Column(name = "serial_number", nullable = false, length = 64)
    private String serialNumber;

    @Column(name = "mac_address", length = 32)
    private String macAddress;

    @Column(nullable = false, length = 64)
    @Builder.Default
    private String vendor = "HUAWEI";

    @Column(nullable = false, length = 120)
    private String model;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "IN_WAREHOUSE"; // IN_WAREHOUSE | ASSIGNED_TECH | INSTALLED_SUBSCRIBER | RMA | RETIRED

    @Column(name = "assigned_technician", length = 150)
    private String assignedTechnician;

    @Column(name = "warehouse_location", length = 150)
    private String warehouseLocation;

    @Column(name = "purchase_date")
    private LocalDate purchaseDate;

    @Column(name = "warranty_until")
    private LocalDate warrantyUntil;

    @Column(columnDefinition = "TEXT")
    private String notes;
}
